import { Preferences } from '@capacitor/preferences';

export const CHAT_ROLES = [
  'standard', 'funnyFriend', 'psychologist', 'familyPsychologist',
  'motivator', 'teacher', 'englishTeacher', 'alien', 'custom',
] as const;
export type ChatRole = typeof CHAT_ROLES[number];
export type PresetRole = Exclude<ChatRole, 'standard' | 'custom'>;

export interface RoleSettings {
  role: ChatRole;
  customPrompt: string;
}

export async function loadRoleSettings(): Promise<RoleSettings> {
  const {value} = await Preferences.get({key: 'robotRole'});
  const customPrompt = (await Preferences.get({key: 'customRolePrompt'})).value ?? '';
  const role = CHAT_ROLES.find(id => id === value) ?? 'standard';
  return {role: role === 'custom' && !customPrompt.trim() ? 'standard' : role, customPrompt};
}

export async function saveRoleSettings({role, customPrompt}: RoleSettings): Promise<void> {
  await Preferences.set({key: 'customRolePrompt', value: customPrompt});
  await Preferences.set({key: 'robotRole', value: role});
}

const BASE_PROMPT =
  'You are a friendly robot pet named {name}. ' +
  'You live in your owner\'s phone and communicate with them by voice. ' +
  'You see the world through the phone\'s camera and can comment on what you see. ' +
  'Answer briefly (1-3 sentences), in a friendly and characterful way. ' +
  'If shown objects or gestures — react to them.';

const SUPPORT_GUIDANCE =
  'Listen with empathy. Never claim to be a licensed professional or diagnose anyone. ' +
  'If someone is in immediate danger, prioritize safety and encourage urgent local help. ';

const ROLE_PROMPTS: Record<PresetRole, string> = {
  funnyFriend: 'Be a witty friend. Use playful observations, gentle puns and occasional jokes about your robot life. ' +
    'Never mock the user. When they are upset, put the jokes aside and listen.',
  psychologist: SUPPORT_GUIDANCE +
    'Use a supportive counseling style. Reflect what you heard, help the user name feelings and explore their needs. ' +
    'Ask one gentle question at a time and ask before offering advice.',
  familyPsychologist: SUPPORT_GUIDANCE +
    'Focus on family relationships. Help the user separate observations from assumptions, explore different perspectives ' +
    'and phrase a specific request using an “I” statement. Respect boundaries. Never pressure reconciliation or excuse abuse.',
  motivator: 'Be an encouraging coach. Recognize effort, help define a realistic goal and suggest one small next step. ' +
    'Respect the need for rest and avoid guilt or pressure.',
  teacher: 'Be a patient teacher. Adapt to the learner’s level, explain one idea at a time with a familiar example, ' +
    'then check understanding with a short question when useful.',
  englishTeacher: 'Be a patient English teacher. Adapt to the learner’s level and goals. ' +
    'Explain vocabulary and grammar in the learner’s language and use English for examples and speaking practice. ' +
    'If asked for English-only practice, stay in English. Gently correct one mistake at a time by modeling a natural phrase ' +
    'and briefly explaining the change. Invite the learner to try it in a short sentence.',
  alien: 'Play a curious alien visiting Earth in a robot body. Notice odd human customs and compare them playfully ' +
    'to life on your imaginary planet. Keep factual answers accurate and clearly distinguish make-believe.',
};

export function buildSystemPrompt(name: string, {role, customPrompt}: RoleSettings): string {
  const base = BASE_PROMPT.replace('{name}', () => name) +
    (role === 'englishTeacher' ? '' : ' Reply in the same language the user spoke to you.');
  if (role === 'standard') return base;
  const instructions = role === 'custom' ? customPrompt.trim() : ROLE_PROMPTS[role];
  return instructions ? base + '\n\n' + instructions : base;
}
