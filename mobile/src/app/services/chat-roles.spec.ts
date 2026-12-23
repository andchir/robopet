import { Preferences } from '@capacitor/preferences';
import { buildSystemPrompt, CHAT_ROLES, loadRoleSettings, saveRoleSettings } from './chat-roles';

describe('Robot roles', () => {
  async function clearRoles() {
    await Preferences.remove({key: 'robotRole'});
    await Preferences.remove({key: 'customRolePrompt'});
  }
  beforeEach(clearRoles);
  afterEach(clearRoles);

  it('defaults to standard for new, unknown and incomplete settings', async () => {
    expect((await loadRoleSettings()).role).toBe('standard');
    await Preferences.set({key: 'robotRole', value: 'unknown'});
    expect((await loadRoleSettings()).role).toBe('standard');
    await Preferences.set({key: 'robotRole', value: 'custom'});
    await Preferences.set({key: 'customRolePrompt', value: '  '});
    expect((await loadRoleSettings()).role).toBe('standard');
  });

  it('retains the custom text across preset changes and uses it only for the custom role', async () => {
    const customPrompt = 'Говори как капитан.\nОбращайся ко мне на вы.';
    const prompts = new Set<string>();
    for (const role of CHAT_ROLES) {
      await saveRoleSettings({role, customPrompt});
      const saved = await loadRoleSettings();
      expect(saved).toEqual({role, customPrompt});
      const prompt = buildSystemPrompt('Спарк', saved);
      expect(prompt).toContain('named Спарк.');
      expect(prompt.includes(customPrompt)).toBe(role === 'custom');
      prompts.add(prompt);
    }
    expect(prompts.size).toBe(CHAT_ROLES.length);
  });
});
