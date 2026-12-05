import type { SupportedLanguage } from "../config/languages";
import type { TranslationEngine } from "../shared/types";

export interface TranslateRequest {
  text: string;
  sourceLanguage: SupportedLanguage;
  targetLanguage: SupportedLanguage;
  signal?: AbortSignal;
}

export interface TranslateResult {
  translatedText: string;
  engine: TranslationEngine;
}

export interface TranslateProvider {
  canTranslate(source: SupportedLanguage, target: SupportedLanguage): Promise<boolean>;
  translate(request: TranslateRequest): Promise<TranslateResult>;
}
