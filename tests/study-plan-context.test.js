import { jest } from '@jest/globals';
import { assessmentQuestions } from '../src/modules/learningProfile/assessment.definition.js';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';
process.env.STUDY_PLAN_HISTORY_DAYS = '30';

const fixtures = {
  subjects: [{ _id: 'subject-a', name: 'Biology' }],
  tasks: [],
  sessions: [],
  moods: [],
  assessments: [],
  plans: [],
  journals: [{ date: '2026-12-01', content: 'private journal text', mood: 'LOW' }],
};
const filters = {};

function modelQuery(key) {
  return {
    sort() { return this; },
    limit() { return this; },
    async lean() { return fixtures[key]; },
  };
}

const Subject = { find: jest.fn((filter) => { filters.subjects = filter; return modelQuery('subjects'); }) };
const StudyTask = { find: jest.fn((filter) => { filters.tasks = filter; return modelQuery('tasks'); }) };
const StudySession = { find: jest.fn((filter) => { filters.sessions = filter; return modelQuery('sessions'); }) };
const MoodCheckIn = { find: jest.fn((filter) => { filters.moods = filter; return modelQuery('moods'); }) };
const Assessment = { find: jest.fn((filter) => { filters.assessments = filter; return modelQuery('assessments'); }) };
const StudyPlan = { find: jest.fn((filter) => { filters.plans = filter; return modelQuery('plans'); }) };
const JournalEntry = { find: jest.fn((filter) => { filters.journals = filter; return modelQuery('journals'); }) };
let profileFixture = null;
const LearningProfile = { findOne: jest.fn(() => ({ lean: async () => profileFixture })) };
const validAnswers = Object.fromEntries(assessmentQuestions.map((question) => [
  question.id,
  { selected: question.type === 'multiple' ? [question.choices[0].value] : question.choices[0].value },
]));

jest.unstable_mockModule('../src/models/planner.model.js', () => ({ Subject, StudyTask, StudySession, StudyPlan }));
jest.unstable_mockModule('../src/models/wellness.model.js', () => ({ MoodCheckIn, Assessment, JournalEntry }));
jest.unstable_mockModule('../src/models/learning-profile.model.js', () => ({ LearningProfile }));

const { buildStudyPlanContext } = await import('../src/modules/ai/study-plan-context.service.js');

describe('study plan personal context', () => {
  beforeEach(() => {
    Object.keys(filters).forEach((key) => delete filters[key]);
    Object.values(fixtures).forEach((records) => records.splice?.(0));
    profileFixture = null;
    fixtures.subjects.push({ _id: 'subject-a', name: 'Biology' });
    fixtures.journals.push({ date: '2026-12-01', content: 'private journal text', mood: 'LOW' });
  });

  test('reads only the authenticated user’s records, bounds the history window, and excludes journals by default', async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    fixtures.tasks.push(
      { title: 'Missed review', scheduledDate: yesterday, status: 'PENDING' },
      { title: 'Completed review', scheduledDate: yesterday, status: 'COMPLETED' },
    );
    fixtures.moods.push({ localDate: yesterday, mood: 'VERY_LOW', intensity: 5, note: 'private note' });

    const context = await buildStudyPlanContext('user-a');
    const serialized = JSON.stringify(context);

    expect(Object.values(filters).every((filter) => filter.userId === 'user-a')).toBe(true);
    expect(filters.tasks.$or).toHaveLength(2);
    expect(filters.moods.localDate.$lte).toBe(new Date().toISOString().slice(0, 10));
    expect(filters.assessments.completedAt.$lte).toBeInstanceOf(Date);
    expect(context.historyWindow.days).toBe(30);
    expect(context.academic.taskHistory).toMatchObject({ considered: 2, completed: 1, missed: 1 });
    expect(context.wellness.lowMoodEntries).toBe(1);
    expect(context.learningProfile).toBeNull();
    expect(serialized).not.toContain('private note');
    expect(serialized).not.toContain('private journal text');
    expect(context.wellness.journalContext.included).toBe(false);
  });

  test('includes only bounded journal excerpts after explicit opt-in', async () => {
    const context = await buildStudyPlanContext('user-a', { includeJournalContext: true });

    expect(context.wellness.journalContext.included).toBe(true);
    expect(context.wellness.journalContext.entries[0].excerpt).toBe('private journal text');
    expect(filters.journals.userId).toBe('user-a');
  });

  test('includes only a completed bounded profile for the authenticated user', async () => {
    profileFixture = {
      assessmentStatus: 'COMPLETED',
      assessmentVersion: 'learning-profile-v1',
      profileVersion: 1,
      answers: { ...validAnswers, q1: { selected: '25-45' } },
      currentPreferences: { focus: { comfortableDuration: '25-45' } },
    };
    const context = await buildStudyPlanContext('user-a');

    expect(filters).toBeDefined();
    expect(LearningProfile.findOne).toHaveBeenCalledWith({ userId: 'user-a', assessmentStatus: 'COMPLETED' });
    expect(context.learningProfile.preferences.focus.comfortableDuration).toBe('25-45');
  });

  test('ignores malformed completed profile preferences', async () => {
    profileFixture = { assessmentStatus: 'COMPLETED', currentPreferences: { arbitrary: 'invalid' }, answers: {} };
    const context = await buildStudyPlanContext('user-a');
    expect(context.learningProfile).toBeNull();
  });
});
