import { ConversationMessage } from '../../models/ai.model.js';
import { StudyPlan, StudyTask } from '../../models/planner.model.js';
import { JournalEntry, MoodCheckIn } from '../../models/wellness.model.js';
import { env } from '../../config/env.js';

export async function fetchSummarySourceData(userId, target = 'today', range) {
  const timeZone = env.DEFAULT_TIMEZONE;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  if (target === 'today') {
    const [moods, journals, tasks] = await Promise.all([
      MoodCheckIn.find({ userId, localDate: today, isDeleted: false }).lean(),
      JournalEntry.find({ userId, date: today, isDeleted: false }).lean(),
      StudyTask.find({ userId, scheduledDate: today, isDeleted: false }).lean(),
    ]);
    return {
      date: today,
      moods: moods.map((m) => ({ mood: m.mood, intensity: m.intensity, note: m.note })),
      journals: journals.map((j) => ({ prompt: j.prompt, content: j.content, mood: j.mood })),
      tasks: tasks.map((t) => ({ title: t.title, status: t.status, priority: t.priority })),
    };
  }

  if (target === 'week') {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const [moods, journals, tasks] = await Promise.all([
      MoodCheckIn.find({ userId, localDate: { $gte: sevenDaysAgo }, isDeleted: false }).sort({ localDate: -1 }).lean(),
      JournalEntry.find({ userId, date: { $gte: sevenDaysAgo }, isDeleted: false }).sort({ date: -1 }).lean(),
      StudyTask.find({ userId, scheduledDate: { $gte: sevenDaysAgo }, isDeleted: false }).sort({ scheduledDate: -1 }).lean(),
    ]);
    return {
      startDate: sevenDaysAgo,
      endDate: today,
      moodCount: moods.length,
      journals: journals.map((j) => ({ date: j.date, prompt: j.prompt, content: j.content })),
      tasksCompleted: tasks.filter((t) => t.status === 'COMPLETED').length,
      tasksTotal: tasks.length,
    };
  }

  if (target === 'study_plan') {
    const plan = await StudyPlan.findOne({ userId, status: { $in: ['ACCEPTED', 'DRAFT', 'ACTIVE'] } }).sort({ updatedAt: -1 }).lean();
    return plan ? { id: String(plan._id), title: plan.title, summary: plan.summary, sessions: plan.sessions } : { message: 'No active study plan found.' };
  }

  if (target === 'journal') {
    const journals = await JournalEntry.find({ userId, isDeleted: false }).sort({ date: -1 }).limit(10).lean();
    return { entries: journals.map((j) => ({ date: j.date, prompt: j.prompt, content: j.content, mood: j.mood })) };
  }

  if (target === 'conversation') {
    const messages = await ConversationMessage.find({ userId, status: 'COMPLETED' }).sort({ createdAt: -1 }).limit(20).lean();
    return { messages: messages.reverse().map((m) => ({ role: m.role, content: m.content })) };
  }

  return { message: 'Unknown summary target.' };
}
