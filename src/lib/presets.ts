import { ExamPreset, MarkingScheme } from './types';

export interface PresetConfig {
  id: ExamPreset;
  label: string;
  shortLabel: string;
  description: string;
  durationMinutes: number;
  markingScheme: MarkingScheme;
  defaultInstructions: string;
}

export const EXAM_PRESETS: Record<ExamPreset, PresetConfig> = {
  JEE_MAIN: {
    id: 'JEE_MAIN',
    label: 'JEE Main',
    shortLabel: 'JEE Main (+4/−1, 180m)',
    description: 'NTA JEE Main pattern: +4 correct, −1 wrong, 0 skipped, 3 hours.',
    durationMinutes: 180,
    markingScheme: { correct: 4, wrong: 1, unattempted: 0 },
    defaultInstructions:
      '1. Each correct answer awards +4 marks.\n2. Each incorrect answer deducts −1 mark.\n3. Unanswered questions carry 0 marks.\n4. Use the Question Palette to jump between questions or switch subject tabs anytime.\n5. Your answers and timer are saved locally on this device until you submit.\n6. Do not switch tabs during the exam — tab switches are recorded.',
  },
  EAPCET: {
    id: 'EAPCET',
    label: 'AP EAPCET',
    shortLabel: 'AP EAPCET (+1/0, 180m)',
    description: 'AP EAPCET pattern: +1 correct, no negative marking, 3 hours.',
    durationMinutes: 180,
    markingScheme: { correct: 1, wrong: 0, unattempted: 0 },
    defaultInstructions:
      '1. Each correct answer awards +1 mark.\n2. There is NO negative marking for incorrect answers.\n3. Unanswered questions carry 0 marks.\n4. Attempt all questions carefully before time runs out.\n5. Your progress is saved locally until final submission.\n6. Tab switches during the exam are logged.',
  },
  NEET: {
    id: 'NEET',
    label: 'NEET UG',
    shortLabel: 'NEET (+4/−1, 200m)',
    description: 'NEET UG pattern: +4 correct, −1 wrong, 0 skipped, 3h 20m.',
    durationMinutes: 200,
    markingScheme: { correct: 4, wrong: 1, unattempted: 0 },
    defaultInstructions:
      '1. Each correct answer awards +4 marks.\n2. Each incorrect answer deducts −1 mark.\n3. Unanswered questions carry 0 marks.\n4. Total duration is 200 minutes (3 hours 20 minutes).\n5. Avoid blind guessing due to negative marking.\n6. Tab switches during the exam are recorded.',
  },
  CUSTOM: {
    id: 'CUSTOM',
    label: 'Custom',
    shortLabel: 'Custom Pattern',
    description: 'Configure your own duration and marking scheme.',
    durationMinutes: 60,
    markingScheme: { correct: 4, wrong: 1, unattempted: 0 },
    defaultInstructions:
      '1. Read every question carefully before selecting an option.\n2. Click Save & Next to save your response.\n3. Use Mark for Review to revisit tricky questions.\n4. Avoid switching browser tabs during the test.',
  },
};

export const PRESET_LIST: PresetConfig[] = [
  EXAM_PRESETS.JEE_MAIN,
  EXAM_PRESETS.EAPCET,
  EXAM_PRESETS.NEET,
  EXAM_PRESETS.CUSTOM,
];

export function formatMarkingBadge(scheme: MarkingScheme): string {
  const wrongStr = scheme.wrong > 0 ? `−${scheme.wrong}` : '0';
  return `+${scheme.correct} / ${wrongStr}`;
}
