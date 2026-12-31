import express from 'express';
import helmet from 'helmet';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { escapeHtml, setUserFileHeaders } from './utils';

describe('escapeHtml', () => {
  it('escapes characters that could break out of an element or an attribute', () => {
    expect(escapeHtml(`</title><script src="/x.js"></script> 'a' & "b"`)).toBe(
      '&lt;/title&gt;&lt;script src=&quot;/x.js&quot;&gt;&lt;/script&gt; &#39;a&#39; &amp; &quot;b&quot;',
    );
  });

  it('keeps ordinary text as is', () => {
    expect(escapeHtml('Hyvä kysely – åäö?')).toBe('Hyvä kysely – åäö?');
  });
});

describe('setUserFileHeaders', () => {
  let server: Server;

  beforeAll((done) => {
    const app = express();
    app.use(helmet());
    app.get('/:fileName', (req, res) => {
      setUserFileHeaders(
        res,
        req.params.fileName,
        (req.query.type as string) ?? null,
      );
      res.send(Buffer.from('content'));
    });
    server = app.listen(0, done);
  });

  afterAll((done) => {
    server.close(done);
  });

  async function getHeaders(fileName: string, type?: string) {
    const { port } = server.address() as AddressInfo;
    const query = type == null ? '' : `?type=${encodeURIComponent(type)}`;
    const { headers } = await fetch(
      `http://127.0.0.1:${port}/${encodeURIComponent(fileName)}${query}`,
    );
    return {
      type: headers.get('Content-Type'),
      disposition: headers.get('Content-Disposition'),
      sniffing: headers.get('X-Content-Type-Options'),
    };
  }

  it.each([
    ['kuva.png', 'image/png'],
    ['kuva.jpg', 'image/jpeg'],
    ['liite.pdf', 'application/pdf'],
  ])('shows %s in the browser', async (fileName, type) => {
    await expect(getHeaders(fileName, type)).resolves.toEqual({
      type,
      disposition: null,
      sniffing: 'nosniff',
    });
  });

  it('serves SVG as an image, but as a download when opened directly', async () => {
    await expect(getHeaders('kuva.svg', 'image/svg+xml')).resolves.toEqual({
      type: 'image/svg+xml',
      disposition: 'attachment; filename="kuva.svg"',
      sniffing: 'nosniff',
    });
  });

  it.each([
    ['x.js', 'application/javascript'],
    ['x.js', 'text/javascript'],
    ['x.css', 'text/css'],
    ['x.html', 'text/html'],
    ['x.js', 'image/png, text/javascript'],
    ['x.js', undefined],
  ])('serves %s (%s) as a plain download', async (fileName, type) => {
    await expect(getHeaders(fileName, type)).resolves.toEqual({
      type: 'application/octet-stream',
      disposition: `attachment; filename="${fileName}"`,
      sniffing: 'nosniff',
    });
  });

  it('keeps special characters in the file name', async () => {
    const { disposition } = await getHeaders('liite €.docx', 'text/plain');
    expect(disposition).toContain("filename*=UTF-8''liite%20%E2%82%AC.docx");
  });
});
