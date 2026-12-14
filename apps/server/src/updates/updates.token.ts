// Versão instalada e se o server pode perguntar ao GitHub pela última release (issue #112).
export const UPDATE_CONFIG = Symbol('UPDATE_CONFIG');

export interface UpdateConfig {
  version: string;
  check: boolean;
}
