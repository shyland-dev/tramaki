import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

const port = Number(process.env.SERVER_PORT ?? 3000);

const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
await app.listen(port);
