import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { listenForInstallPrompt } from './app/pwa/install-prompt';

// Antes do bootstrap: o pedido de instalação do navegador pode chegar antes do Angular subir.
listenForInstallPrompt();

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
