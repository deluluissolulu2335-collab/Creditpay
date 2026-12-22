import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { AppModule } from '../src/app.module';

async function exportOpenApi() {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
  const config = new DocumentBuilder()
    .setTitle('CREDÉ Backend API')
    .setDescription('Generated OpenAPI 3 specification for CREDÉ frontend & integration teams.')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  const doc = SwaggerModule.createDocument(app, config);
  const outPath = join(__dirname, '..', 'docs', 'openapi.json');
  writeFileSync(outPath, JSON.stringify(doc, null, 2), 'utf8');
  await app.close();
  console.log(`Exported OpenAPI spec to ${outPath}`);
}

exportOpenApi().catch((err) => {
  console.error(err);
  process.exit(1);
});
