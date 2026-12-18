import { FileAnswer } from '@interfaces/survey';
import { Download } from '@mui/icons-material';
import {
  alpha,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  Typography,
} from '@mui/material';
import { useToasts } from '@src/stores/ToastContext';
import { useTranslations } from '@src/stores/TranslationContext';
import { request } from '@src/utils/request';
import { saveAs } from 'file-saver';
import JSZip from 'jszip';
import React, { useState } from 'react';

interface Props {
  surveyId: number;
}

const rowSx = { borderBottom: 1, borderColor: 'divider' };

// Checkbox icon has 3px inner whitespace, so offsets are 3px smaller than in the layout plan
const labelSx = {
  margin: 0,
  gap: '11px',
  '& .MuiFormControlLabel-label': { fontSize: 16 },
};

export default function DataExport({ surveyId }: Props) {
  const [displayDialog, setDisplayDialog] = useState(false);
  const [selectedFileFormats, setSelectedFileFormats] = useState({
    csv: true,
    geopackage: false,
    attachments: false,
  });
  const [includePersonalInfo, setIncludePersonalInfo] = useState(false);
  const [answerFormat, setAnswerFormat] = useState('xlsx');
  const { tr } = useTranslations();
  const { showToast } = useToasts();
  const answersFileName = `${tr.DataExport.answers.toLowerCase()}_${surveyId}`;

  const allowedFilesRegex =
    /^data:(image|application)\/(png|jpg|jpeg|pdf|vnd.openxmlformats-officedocument.spreadsheetml.sheet|xlsx|vnd.openxmlformats-officedocument.wordprocessingml.document|docx);base64,/;

  async function exportCSV() {
    try {
      const res = await fetch(
        `/api/answers/${surveyId}/file-export/csv?withPersonalInfo=${includePersonalInfo}`,
        {
          method: 'GET',
        },
      );

      const csvText = await res.text();
      const textBlob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });

      const link = document.createElement('a');
      link.href = URL.createObjectURL(textBlob);
      link.target = '_blank';
      link.download = `${answersFileName}.csv`;
      link.click();
    } catch (err) {
      showToast({
        severity: 'error',
        message: err.message,
      });
    }
  }

  async function exportExcel() {
    try {
      const res = await fetch(
        `/api/answers/${surveyId}/file-export/excel?withPersonalInfo=${includePersonalInfo}`,
        {
          method: 'GET',
        },
      );

      if (!res.ok) {
        throw new Error(tr.DataExport.errorDownloadingExcel);
      }

      const link = document.createElement('a');
      link.href = URL.createObjectURL(await res.blob());
      link.download = `${answersFileName}.xlsx`;
      link.click();
    } catch (err) {
      showToast({
        severity: 'error',
        message: err.message,
      });
    }
  }

  async function exportGeoPackage() {
    try {
      const res = await fetch(
        `/api/answers/${surveyId}/file-export/geopackage?withPersonalInfo=${includePersonalInfo}`,
        {
          method: 'GET',
        },
      );

      if (!res.ok) {
        let error: string | object = await res.text();
        error = JSON.parse(error as string);
        throw {
          ...(typeof error === 'object'
            ? error
            : {
                text: error,
              }),
          status: res.status,
        };
      }

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const blobLink = document.createElement('a');
      blobLink.href = blobUrl;
      blobLink.download = 'geopackage.gpkg';
      blobLink.click();
    } catch (err) {
      showToast({
        severity: 'error',
        message: err.message,
      });
    }
  }

  async function exportAttachments() {
    try {
      const files = (await request(
        `/api/answers/${surveyId}/file-export/attachments`,
      )) as FileAnswer[];

      const zip = new JSZip();
      files.map((file) =>
        zip.file(
          file.fileName,
          file.fileString.replace(allowedFilesRegex, ''),
          { base64: true },
        ),
      );
      const blob = await zip.generateAsync({ type: 'blob' });
      saveAs(blob, 'vastaukset.zip');
    } catch (err) {
      showToast({ severity: 'error', message: err.message });
    }
  }

  return (
    <>
      <Button
        startIcon={<Download />}
        sx={{ marginRight: 'auto' }}
        variant="contained"
        onClick={() => setDisplayDialog((prev) => !prev)}
      >
        {tr.DataExport.exportAnswers}
      </Button>
      <Dialog
        open={displayDialog}
        onClose={() => setDisplayDialog(false)}
        slotProps={{ paper: { sx: { width: 472, minHeight: '500px' } } }}
      >
        <Box
          sx={{
            padding: 3,
            paddingBottom: 2,
            display: 'flex',
            flexDirection: 'column',
            gap: 0.5,
          }}
        >
          <DialogTitle sx={{ padding: 0, fontSize: 22, fontWeight: 500 }}>
            {tr.DataExport.surveyAnswerExport}
          </DialogTitle>
          <Typography sx={{ fontSize: 15, color: 'text.secondary' }}>
            {tr.DataExport.chooseFileFormat}
          </Typography>
        </Box>
        <Box sx={{ borderTop: 1, borderColor: 'divider' }}>
          <Box
            sx={{ ...rowSx, paddingX: '21px', paddingTop: 1, paddingBottom: 2 }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                minHeight: 48,
                paddingRight: '3px',
              }}
            >
              <FormControlLabel
                sx={labelSx}
                label={tr.DataExport.answers}
                control={
                  <Checkbox
                    sx={{ padding: 0 }}
                    checked={selectedFileFormats.csv}
                    onChange={(event) =>
                      setSelectedFileFormats({
                        ...selectedFileFormats,
                        csv: event.target.checked,
                      })
                    }
                  />
                }
              />
              {selectedFileFormats.csv && (
                <RadioGroup
                  row
                  aria-label={tr.DataExport.answers}
                  value={answerFormat}
                  onChange={(event) => setAnswerFormat(event.target.value)}
                  sx={{
                    flexWrap: 'nowrap',
                    border: '1px solid',
                    borderColor: 'primary.main',
                    borderRadius: 1,
                    overflow: 'hidden',
                  }}
                >
                  {['xlsx', 'csv'].map((format) => (
                    <FormControlLabel
                      key={format}
                      value={format}
                      label={format}
                      control={<Radio size="small" sx={{ padding: 0 }} />}
                      sx={{
                        margin: 0,
                        height: 36,
                        paddingX: 1.5,
                        gap: 1,
                        '&:not(:first-of-type)': {
                          borderLeft: '1px solid',
                          borderColor: 'primary.main',
                        },
                        '& .MuiFormControlLabel-label': { fontSize: 14 },
                        ...(answerFormat === format
                          ? {
                              backgroundColor: (theme) =>
                                alpha(theme.palette.primary.main, 0.08),
                              color: 'primary.dark',
                              '& .MuiFormControlLabel-label': {
                                fontSize: 14,
                                fontWeight: 500,
                              },
                            }
                          : { color: 'text.secondary' }),
                      }}
                    />
                  ))}
                </RadioGroup>
              )}
            </Box>
            {selectedFileFormats.csv && (
              <FormControlLabel
                sx={{
                  ...labelSx,
                  minHeight: 36,
                  paddingLeft: 4,
                  gap: '9px',
                  color: 'text.secondary',
                  '& .MuiFormControlLabel-label': { fontSize: 14 },
                }}
                label={tr.DataExport.personalInfo}
                control={
                  <Checkbox
                    sx={{ padding: 0 }}
                    checked={includePersonalInfo}
                    onChange={(event) =>
                      setIncludePersonalInfo(event.target.checked)
                    }
                  />
                }
              />
            )}
          </Box>
          <Box sx={{ ...rowSx, paddingX: '21px' }}>
            <FormControlLabel
              sx={{ ...labelSx, minHeight: 56 }}
              label="Geopackage"
              control={
                <Checkbox
                  sx={{ padding: 0 }}
                  checked={selectedFileFormats.geopackage}
                  onChange={(event) =>
                    setSelectedFileFormats({
                      ...selectedFileFormats,
                      geopackage: event.target.checked,
                    })
                  }
                />
              }
            />
          </Box>
          <Box sx={{ ...rowSx, paddingX: '21px' }}>
            <FormControlLabel
              sx={{ ...labelSx, minHeight: 56 }}
              label={tr.DataExport.attachments}
              control={
                <Checkbox
                  sx={{ padding: 0 }}
                  checked={selectedFileFormats.attachments}
                  onChange={(event) =>
                    setSelectedFileFormats({
                      ...selectedFileFormats,
                      attachments: event.target.checked,
                    })
                  }
                />
              }
            />
          </Box>
        </Box>
        <DialogActions sx={{ paddingX: 2, paddingY: 1.5, marginTop: 'auto' }}>
          <Button
            sx={{ height: 40, paddingX: 2 }}
            onClick={() => setDisplayDialog(false)}
          >
            {tr.commands.cancel}
          </Button>
          <Button
            variant="contained"
            sx={{ height: 40, paddingX: 2.5 }}
            onClick={() => {
              setDisplayDialog(false);
              if (selectedFileFormats.csv) {
                answerFormat === 'xlsx' ? exportExcel() : exportCSV();
              }
              selectedFileFormats.geopackage && exportGeoPackage();
              selectedFileFormats.attachments && exportAttachments();
            }}
          >
            {tr.DataExport.download}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
