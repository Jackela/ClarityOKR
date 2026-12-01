/**
 * Main entry point for the Angular renderer application.
 *
 * Zone.js is loaded via polyfills.ts which is configured in angular.json.
 * This explicit import ensures zone.js is loaded before Angular bootstraps,
 * which is critical for proper change detection in Electron environments.
 */
import './polyfills';

import { bootstrapApplication } from '@angular/platform-browser';
import {
  ErrorHandler,
  inject,
  provideAppInitializer,
  provideZoneChangeDetection,
} from '@angular/core';

import { AppComponent } from './app/app.component';
import { ReminderStore } from './app/closed-loop/reminder.store';
import { IpcLlmGateway } from './app/clarification/services/ipc-llm-gateway.service';
import { GlobalErrorHandler } from './app/core/error-handler';
import { Logger } from './app/core/services/logger.service';
import { environment } from './environments/environment';

function createLogger(): Logger {
  const logger = new Logger();
  logger.setLevel(environment.logLevel);
  return logger;
}

bootstrapApplication(AppComponent, {
  providers: [
    provideZoneChangeDetection(),
    { provide: 'LlmGateway', useClass: IpcLlmGateway },
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    // The level is set before anything logs (an app initializer or a constructor), not after bootstrap.
    { provide: Logger, useFactory: createLogger },
    // #84 review: reminders run in every window that can show the note (the main-window
    // results panel and the sticky shell), not only inside the shell.
    provideAppInitializer(() => inject(ReminderStore).start()),
  ],
}).catch((err: unknown) => {
  const logger = new Logger();
  logger.error(err);
});
