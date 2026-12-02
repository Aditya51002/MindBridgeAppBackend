export const ASSESSMENT_VERSION = 'learning-profile-v1';

const choice = (value, label) => ({ value, label });
const question = (id, category, text, type, choices, extras = {}) => ({
  id,
  category,
  text,
  type,
  choices: choices.map(([value, label]) => choice(value, label)),
  ...extras,
});

export const assessmentQuestions = [
  question('q1', 'focus', 'How long can you comfortably concentrate on a study task before needing a break?', 'single', [
    ['under-15', 'Less than 15 minutes'], ['15-25', '15–25 minutes'], ['25-45', '25–45 minutes'],
    ['45-60', '45–60 minutes'], ['over-60', 'More than 60 minutes'],
  ]),
  question('q2', 'focus', 'What usually distracts you while studying?', 'multiple', [
    ['phone', 'Phone or social media'], ['noise', 'Background noise'], ['thoughts', 'Random thoughts'],
    ['tiredness', 'Feeling tired'], ['difficult-subjects', 'Difficult or boring subjects'],
    ['interruptions', 'External interruptions'], ['rarely-distracted', 'I rarely get distracted'],
  ], { exclusiveChoices: ['rarely-distracted'] }),
  question('q3', 'focus', 'At what time of the day do you feel most productive?', 'single', [
    ['early-morning', 'Early morning'], ['morning', 'Morning'], ['afternoon', 'Afternoon'],
    ['evening', 'Evening'], ['late-night', 'Late night'], ['varies', 'It varies'],
  ]),
  question('q4', 'focus', 'How frequently do you lose concentration while studying?', 'single', [
    ['almost-always', 'Almost always'], ['frequently', 'Frequently'], ['sometimes', 'Sometimes'],
    ['rarely', 'Rarely'], ['almost-never', 'Almost never'],
  ]),
  question('q5', 'focus', 'What do you usually do when you lose concentration?', 'single', [
    ['short-break', 'Take a short break'], ['switch-subject', 'Switch to another subject'],
    ['check-phone', 'Check my phone'], ['stop', 'Stop studying'], ['push-through', 'Push myself to continue'],
    ['other', 'Something else'],
  ], { allowOther: true }),
  question('q6', 'studyHabits', 'How much time do you actually spend studying on an average day?', 'single', [
    ['under-1', 'Less than 1 hour'], ['1-2', '1–2 hours'], ['2-4', '2–4 hours'],
    ['4-6', '4–6 hours'], ['over-6', 'More than 6 hours'], ['varies', 'It varies significantly'],
  ]),
  question('q7', 'studyHabits', 'How consistently do you follow a study schedule?', 'single', [
    ['never', 'I do not follow a schedule'], ['rarely', 'Rarely'], ['sometimes', 'Sometimes'],
    ['most-days', 'Most days'], ['almost-every-day', 'Almost every day'],
  ]),
  question('q8', 'studyHabits', 'When do you usually start preparing for examinations?', 'single', [
    ['1-2-days', '1–2 days before'], ['1-week', 'About a week before'], ['2-3-weeks', '2–3 weeks before'],
    ['1-month', 'About a month before'], ['continuous', 'I prepare continuously'],
  ]),
  question('q9', 'studyHabits', 'What is the biggest reason you fail to complete planned study tasks?', 'single', [
    ['motivation', 'Lack of motivation'], ['time-management', 'Poor time management'],
    ['topic-difficulty', 'Difficulty understanding the topic'], ['distractions', 'Distractions'],
    ['commitments', 'Unexpected commitments'], ['usually-complete', 'I usually complete my planned tasks'],
  ]),
  question('q10', 'motivation', 'What motivates you most to study?', 'multiple', [
    ['grades', 'Better grades'], ['career', 'Career and placement opportunities'],
    ['interest', 'Personal interest'], ['competition', 'Competition'], ['expectations', 'Family or academic expectations'],
    ['growth', 'Personal growth'], ['combination', 'A combination of these'],
  ], { exclusiveChoices: ['combination'] }),
  question('q11', 'motivation', 'What do you usually do when you encounter a difficult topic?', 'single', [
    ['persist', 'Continue trying until I understand it'], ['alternative-explanation', 'Search for another explanation'],
    ['ask-help', 'Ask someone for help'], ['return-later', 'Skip it and return later'],
    ['avoid', 'Avoid it because it feels difficult'],
  ]),
  question('q12', 'motivation', 'What kind of motivation works best for you?', 'single', [
    ['small-goals', 'Small achievable goals'], ['reminders', 'Reminders'],
    ['progress-tracking', 'Progress tracking and achievements'], ['encouragement', 'Encouragement'],
    ['deadlines', 'Deadlines and challenges'], ['independence', 'Freedom to work independently'],
  ]),
  question('q13', 'wellbeing', 'How do you usually feel when multiple assignments or deadlines approach?', 'single', [
    ['calm', 'I remain calm'], ['slight-stress', 'I experience slight stress'],
    ['overwhelmed', 'I feel overwhelmed'], ['anxious', 'I become anxious and struggle to concentrate'],
    ['depends', 'It depends on the situation'],
  ]),
  question('q14', 'wellbeing', 'What do you usually do when you feel stressed about studying?', 'single', [
    ['break', 'Take a break'], ['talk', 'Talk to someone'], ['music-relax', 'Listen to music or relax'],
    ['continue', 'Continue studying'], ['avoid-study', 'Avoid studying'], ['unsure', 'I am not sure'],
  ]),
  question('q15', 'wellbeing', 'How would you prefer MindBridge to support you when you feel overwhelmed?', 'multiple', [
    ['listen', 'Listen without judging'], ['practical-solutions', 'Suggest practical solutions'],
    ['relaxation', 'Guide me through breathing or relaxation exercises'], ['reorganize', 'Help reorganize my schedule'],
    ['encouragement', 'Encourage me'], ['independence', 'Give me space and let me work independently'],
  ]),
  question('q16', 'learningPreferences', 'Which learning methods work best for you?', 'multiple', [
    ['reading', 'Reading books or notes'], ['videos', 'Watching videos'],
    ['practice', 'Solving practical problems'], ['visuals', 'Diagrams and mind maps'],
    ['teaching', 'Teaching someone else'], ['combination', 'A combination of methods'],
  ], { exclusiveChoices: ['combination'] }),
  question('q17', 'learningPreferences', 'How do you prefer to revise what you have learned?', 'multiple', [
    ['rereading', 'Rereading notes'], ['practice-questions', 'Solving practice questions'],
    ['active-recall', 'Recalling information without looking'], ['explaining', 'Teaching or explaining the topic'],
    ['summaries', 'Creating summaries'], ['no-method', 'I do not have a regular revision method'],
  ], { exclusiveChoices: ['no-method'] }),
  question('q18', 'learningPreferences', 'What kind of study schedule do you prefer?', 'single', [
    ['strict', 'Strict timetable'], ['flexible', 'Flexible daily goals'],
    ['short-sessions', 'Short sessions with frequent breaks'], ['long-sessions', 'Longer uninterrupted sessions'],
    ['spontaneous', 'Spontaneous study without a fixed schedule'],
  ]),
  question('q19', 'goals', 'What would you most like to improve?', 'single', [
    ['concentration', 'Concentration'], ['consistency', 'Study consistency'], ['time-management', 'Time management'],
    ['performance', 'Academic performance'], ['stress-management', 'Stress management'],
    ['confidence-motivation', 'Confidence and motivation'], ['multiple-areas', 'Multiple areas'],
  ]),
  question('q20', 'goals', 'What would you like MindBridge to help you with?', 'multiple', [
    ['study-routine', 'Building a consistent study routine'], ['stress', 'Managing emotions and stress'],
    ['concentration', 'Improving concentration'], ['academic-progress', 'Tracking academic progress'],
    ['motivation', 'Staying motivated'], ['balance', 'Maintaining a healthy study-life balance'],
    ['all', 'All of these'],
  ], { exclusiveChoices: ['all'] }),
];

export function validateAnswers(answers, { complete = false } = {}) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return false;
  const known = new Map(assessmentQuestions.map((item) => [item.id, item]));
  const entries = Object.entries(answers);
  if (entries.some(([id]) => !known.has(id))) return false;
  if (complete && entries.length !== assessmentQuestions.length) return false;

  return entries.every(([id, answer]) => {
    const item = known.get(id);
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return false;
    if (Object.keys(answer).some((key) => !['selected', 'otherText'].includes(key))) return false;
    const allowed = new Set(item.choices.map(({ value }) => value));
    const selected = answer.selected;
    if (item.type === 'single' && (typeof selected !== 'string' || !allowed.has(selected))) return false;
    if (item.type === 'multiple' && (!Array.isArray(selected) || selected.length === 0
      || selected.some((value) => typeof value !== 'string' || !allowed.has(value))
      || new Set(selected).size !== selected.length)) return false;
    if (Array.isArray(selected) && item.exclusiveChoices?.some((value) => selected.includes(value) && selected.length > 1)) return false;
    if (answer.otherText != null && (typeof answer.otherText !== 'string'
      || answer.otherText.trim().length > 200 || !item.allowOther || selected !== 'other')) return false;
    if (item.allowOther && selected === 'other' && !answer.otherText?.trim()) return false;
    return true;
  });
}

export function createLearningPreferences(answers) {
  const selected = (id) => answers[id].selected;
  const oneOrMany = (id) => selected(id);
  const refocus = selected('q5') === 'other' ? answers.q5.otherText.trim() : selected('q5');
  return {
    focus: {
      comfortableDuration: oneOrMany('q1'),
      commonDistractions: oneOrMany('q2'),
      productiveTime: oneOrMany('q3'),
      concentrationFrequency: oneOrMany('q4'),
      refocusStrategy: refocus,
    },
    studyHabits: {
      dailyStudyHours: oneOrMany('q6'),
      scheduleConsistency: oneOrMany('q7'),
      examPreparation: oneOrMany('q8'),
      commonObstacles: oneOrMany('q9'),
    },
    motivation: {
      primaryFactors: oneOrMany('q10'),
      difficultyStrategy: oneOrMany('q11'),
      preferredMotivation: oneOrMany('q12'),
    },
    wellbeing: {
      stressResponse: oneOrMany('q13'),
      copingStrategies: oneOrMany('q14'),
      preferredSupport: oneOrMany('q15'),
    },
    learningPreferences: {
      methods: oneOrMany('q16'),
      revisionMethods: oneOrMany('q17'),
      schedulePreference: oneOrMany('q18'),
    },
    goals: {
      improvementAreas: oneOrMany('q19'),
      expectedSupport: oneOrMany('q20'),
    },
  };
}

export function getSafeLearningPreferences(profile) {
  if (profile?.assessmentStatus !== 'COMPLETED' || !validateAnswers(profile.answers, { complete: true })) return null;
  return createLearningPreferences(profile.answers);
}
