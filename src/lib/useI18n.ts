import { useMemo } from 'react';
import { useWorkspace } from '../providers/workspace/WorkspaceProvider';
import { translate, type AppLanguage } from './i18n';

export interface I18n {
  language: AppLanguage;
  t: (key: string, variables?: Record<string, string | number>) => string;
}

export function useI18n(): I18n {
  const { language } = useWorkspace();
  return useMemo(
    () => ({
      language,
      t: (key, variables) => translate(language, key, variables),
    }),
    [language],
  );
}
