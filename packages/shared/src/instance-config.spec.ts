import { describe, expect, it } from 'vitest';
import { configProblems } from './instance-config.ts';

describe('configProblems', () => {
  const smtp = { host: 'smtp.x.com', port: '587', secure: 'false', from: 'a@x.com' };

  it('aponta só os campos obrigatórios que faltam', () => {
    expect(configProblems('jira', { clientId: 'x', clientSecret: ' ' })).toEqual(['clientSecret']);
    expect(configProblems('smtp', smtp)).toEqual([]);
  });

  it('confere a porta e a opção de TLS do email', () => {
    expect(configProblems('smtp', { ...smtp, port: '70000' })).toEqual(['port']);
    expect(configProblems('smtp', { ...smtp, port: '25.5', secure: 'sim' })).toEqual([
      'port',
      'secure',
    ]);
  });
});
