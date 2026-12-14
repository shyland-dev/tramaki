import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { listenForInstallPrompt } from './app/pwa/install-prompt';
import { applyLocale, storedLocale } from './app/i18n/locale';
import { applyFontScale, storedFontScale } from './app/settings/font-scale';

// Antes do bootstrap: o pedido de instalação do navegador pode chegar antes do Angular subir.
listenForInstallPrompt();
// Tamanho da fonte escolhido em Configurações (#160), antes da primeira pintura.
applyFontScale(storedFontScale());
// Idioma (ADR 0020): `<html lang>` certo desde a primeira pintura (leitores de tela, hifenização).
applyLocale(storedLocale());

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
