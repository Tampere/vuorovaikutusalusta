import { createSurvey, updateSurvey } from '@src/application/survey';
import { mockUser } from '@src/auth';
import { getDb, initializeDatabase } from '@src/database';
import logger from '@src/logger';
import { upsertUser } from '@src/user';

const l = (fi: string, en: string) => ({ fi, en });

async function seedSurvey() {
  await initializeDatabase();

  // Local dev user, so the survey shows up in local admin UI
  const user = await upsertUser(mockUser);

  // Feature style tables may be empty locally, fall back to null like the admin UI defaults
  const markerIcon =
    (
      await getDb().oneOrNone<{ svg: string }>(
        `SELECT svg FROM application.map_marker_icon ORDER BY idx ASC LIMIT 1`,
      )
    )?.svg ?? null;
  const strokeColor =
    (
      await getDb().oneOrNone<{ value: string }>(
        `SELECT value FROM application.map_stroke_color ORDER BY idx ASC LIMIT 1`,
      )
    )?.value ?? null;

  const survey = await createSurvey(user);
  const [page] = survey.pages;
  const now = new Date();

  const updated = await updateSurvey({
    ...survey,
    name: `seed-survey-${now.getTime()}`,
    title: l(
      'Testikysely kaikilla kysymystyypeillä',
      'Test survey with all question types',
    ),
    subtitle: l('Luotu seed-skriptillä', 'Created by the seed script'),
    author: user.fullName,
    authorUnit: 'Testiyksikkö',
    startDate: now,
    endDate: new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()),
    localisationEnabled: true,
    createdAt: now,
    updatedAt: now,
    thanksPage: {
      title: l('Kiitos vastauksistasi!', 'Thank you for your answers!'),
      text: l('Vastauksesi on tallennettu.', 'Your answers have been saved.'),
    },
    pages: [
      {
        ...page,
        title: l('Kaikki kysymystyypit', 'All question types'),
        sections: [
          {
            id: -1,
            type: 'text',
            title: l('Tervetuloa', 'Welcome'),
            body: l(
              'Tämä kysely sisältää kaikki kysymystyypit.',
              'This survey contains all question types.',
            ),
            bodyColor: '#000000',
          },
          {
            id: -2,
            type: 'personal-info',
            title: l('Yhteystiedot', 'Contact information'),
            isRequired: false,
            askName: true,
            askEmail: true,
            askPhone: true,
            askAddress: true,
            customQuestions: [
              { ask: false, label: l('Syntymävuosi', 'Year of birth') },
              { ask: true, label: l('Ammatti', 'Occupation') },
              { ask: false, label: l('', '') },
            ],
          },
          {
            id: -3,
            type: 'radio',
            title: l(
              'Kuinka usein käytät joukkoliikennettä?',
              'How often do you use public transport?',
            ),
            isRequired: true,
            allowCustomAnswer: true,
            displaySelection: false,
            options: [
              { text: l('Päivittäin', 'Daily') },
              { text: l('Viikoittain', 'Weekly') },
              { text: l('Harvoin', 'Rarely') },
            ],
          },
          {
            id: -4,
            type: 'checkbox',
            title: l(
              'Mitä kulkumuotoja käytät?',
              'Which modes of transport do you use?',
            ),
            isRequired: false,
            answerLimits: { min: 1, max: 3 },
            allowCustomAnswer: true,
            displaySelection: true,
            options: [
              { text: l('Kävely', 'Walking') },
              { text: l('Pyöräily', 'Cycling') },
              { text: l('Bussi', 'Bus') },
              { text: l('Raitiovaunu', 'Tram') },
            ],
          },
          {
            id: -5,
            type: 'free-text',
            title: l('Kerro vapaasti ajatuksistasi', 'Tell us your thoughts'),
            isRequired: false,
            maxLength: 500,
          },
          {
            id: -6,
            type: 'numeric',
            title: l(
              'Kuinka monta vuotta olet asunut Tampereella?',
              'How many years have you lived in Tampere?',
            ),
            isRequired: false,
            minValue: 0,
            maxValue: 100,
          },
          {
            id: -7,
            type: 'map',
            title: l(
              'Merkitse kartalle tärkeä paikka',
              'Mark an important place on the map',
            ),
            isRequired: false,
            selectionTypes: ['point', 'line', 'area'],
            featureStyles: {
              point: { markerIcon },
              line: { strokeStyle: 'solid', strokeColor },
              area: { strokeStyle: 'dashed', strokeColor },
            },
            subQuestions: [
              {
                id: -8,
                type: 'free-text',
                title: l(
                  'Miksi paikka on tärkeä?',
                  'Why is the place important?',
                ),
                isRequired: false,
                maxLength: 200,
              },
              {
                id: -9,
                type: 'radio',
                title: l(
                  'Kuinka usein käyt paikassa?',
                  'How often do you visit the place?',
                ),
                isRequired: false,
                allowCustomAnswer: false,
                displaySelection: false,
                options: [
                  { text: l('Usein', 'Often') },
                  { text: l('Joskus', 'Sometimes') },
                ],
              },
            ],
          },
          {
            id: -10,
            type: 'sorting',
            title: l('Järjestä tärkeysjärjestykseen', 'Sort by importance'),
            isRequired: false,
            options: [
              { text: l('Viheralueet', 'Green areas') },
              { text: l('Palvelut', 'Services') },
              { text: l('Liikenneyhteydet', 'Transport connections') },
            ],
          },
          {
            id: -11,
            type: 'slider',
            title: l(
              'Kuinka tyytyväinen olet asuinalueeseesi?',
              'How satisfied are you with your neighbourhood?',
            ),
            isRequired: false,
            presentationType: 'literal',
            minValue: 0,
            maxValue: 10,
            minLabel: l('Tyytymätön', 'Dissatisfied'),
            maxLabel: l('Tyytyväinen', 'Satisfied'),
          },
          {
            id: -12,
            type: 'matrix',
            title: l('Arvioi seuraavat asiat', 'Rate the following'),
            isRequired: false,
            allowEmptyAnswer: true,
            classes: [
              l('Huono', 'Poor'),
              l('Kohtalainen', 'Fair'),
              l('Hyvä', 'Good'),
            ],
            subjects: [
              l('Turvallisuus', 'Safety'),
              l('Siisteys', 'Cleanliness'),
            ],
          },
          {
            id: -13,
            type: 'multi-matrix',
            title: l(
              'Milloin käytät seuraavia palveluita?',
              'When do you use the following services?',
            ),
            isRequired: false,
            allowEmptyAnswer: true,
            answerLimits: { min: 0, max: 2 },
            classes: [
              l('Aamulla', 'Morning'),
              l('Päivällä', 'Daytime'),
              l('Illalla', 'Evening'),
            ],
            subjects: [
              l('Kirjasto', 'Library'),
              l('Uimahalli', 'Swimming hall'),
            ],
          },
          {
            id: -14,
            type: 'grouped-checkbox',
            title: l(
              'Valitse kiinnostavat aktiviteetit',
              'Choose interesting activities',
            ),
            isRequired: false,
            answerLimits: { min: 0, max: 3 },
            groups: [
              {
                id: -1,
                name: l('Ulkoilu', 'Outdoors'),
                options: [
                  { text: l('Retkeily', 'Hiking') },
                  { text: l('Hiihto', 'Skiing') },
                ],
              },
              {
                id: -2,
                name: l('Kulttuuri', 'Culture'),
                options: [
                  { text: l('Teatteri', 'Theatre') },
                  { text: l('Museot', 'Museums') },
                ],
              },
            ],
          },
          {
            id: -15,
            type: 'categorized-checkbox',
            title: l(
              'Valitse kehitettävät kohteet',
              'Choose places to develop',
            ),
            isRequired: false,
            answerLimits: { min: 0, max: 2 },
            categoryGroups: [
              {
                id: 'seed-group-1',
                idx: 0,
                name: l('Alue', 'Area'),
                categories: [
                  { id: 'seed-category-1', name: l('Keskusta', 'City centre') },
                  { id: 'seed-category-2', name: l('Lähiö', 'Suburb') },
                ],
              },
            ],
            options: [
              {
                text: l('Kauppatori', 'Market square'),
                categories: ['seed-category-1'],
              },
              {
                text: l('Lähipuisto', 'Local park'),
                categories: ['seed-category-2'],
              },
            ],
          },
          {
            id: -16,
            type: 'attachment',
            title: l('Lisää liite', 'Add an attachment'),
            isRequired: false,
          },
        ],
      },
    ],
  });

  logger.info(`Seeded survey ${updated.id} (${updated.name})`);
}

seedSurvey()
  .catch((error) => {
    logger.error(error);
    process.exitCode = 1;
  })
  // Imported modules keep handles open, so exit explicitly
  .finally(() => process.exit());
