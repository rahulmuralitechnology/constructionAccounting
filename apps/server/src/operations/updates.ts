import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  formatGenericUpdateManifest,
  parseGenericUpdateManifest,
  parseSemver,
  type GenericUpdateManifest,
} from '@ledgerworks/domain';
import { UPLOAD_BODY_LIMIT } from '../attachments/store';

export interface DesktopUpdateRouteOptions {
  updatesDir: string;
}

const SAFE_FILENAME_REGEX = /^[A-Za-z0-9._-]+$/;

const publishBody = z.object({
  version: z.string().min(5).max(50),
  fileName: z
    .string()
    .min(3)
    .max(200)
    .regex(SAFE_FILENAME_REGEX, 'Installer filename contains unsupported characters.'),
  contentBase64: z.string().min(4),
  releaseNotes: z.string().max(4000).optional(),
});

const fileParams = z.object({
  filename: z.string().regex(SAFE_FILENAME_REGEX),
});

function manifestPath(updatesDir: string) {
  return path.join(updatesDir, 'latest.yml');
}

function readCurrentManifest(updatesDir: string): GenericUpdateManifest | null {
  const file = manifestPath(updatesDir);
  if (!existsSync(file)) return null;
  try {
    return parseGenericUpdateManifest(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function registerDesktopUpdateFeedRoutes(
  app: FastifyInstance,
  options: DesktopUpdateRouteOptions,
) {
  const updatesDir = options.updatesDir;

  app.get('/updates/latest.yml', async (_request, reply) => {
    const file = manifestPath(updatesDir);
    if (!existsSync(file)) {
      return reply.code(404).send({
        code: 'NOT_FOUND',
        message: 'No desktop installer release has been published yet.',
      } satisfies ApiErrorBody);
    }
    const content = readFileSync(file, 'utf8');
    return reply
      .header('Content-Type', 'text/yaml; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .send(content);
  });

  app.get('/updates/:filename', async (request, reply) => {
    const parsed = fileParams.safeParse(request.params);
    if (!parsed.success) {
      return reply.code(404).send({
        code: 'NOT_FOUND',
        message: 'Update artifact not found.',
      } satisfies ApiErrorBody);
    }
    const resolvedDir = path.resolve(updatesDir);
    const candidate = path.resolve(resolvedDir, parsed.data.filename);
    if (!candidate.startsWith(`${resolvedDir}${path.sep}`) || !existsSync(candidate)) {
      return reply.code(404).send({
        code: 'NOT_FOUND',
        message: 'Update artifact not found.',
      } satisfies ApiErrorBody);
    }
    const stat = statSync(candidate);
    if (!stat.isFile()) {
      return reply.code(404).send({
        code: 'NOT_FOUND',
        message: 'Update artifact not found.',
      } satisfies ApiErrorBody);
    }
    const bytes = readFileSync(candidate);
    const contentType = parsed.data.filename.endsWith('.yml')
      ? 'text/yaml; charset=utf-8'
      : 'application/octet-stream';
    return reply
      .header('Content-Type', contentType)
      .header('Content-Length', String(bytes.byteLength))
      .header('Cache-Control', 'no-store')
      .send(bytes);
  });
}

export function registerDesktopUpdateAdminRoutes(
  app: FastifyInstance,
  options: { updatesDir: string; requireSession: preHandlerHookHandler },
) {
  const { updatesDir, requireSession } = options;

  app.get(
    '/admin/desktop-updates',
    { preHandler: requireSession },
    async (request, reply) => {
      if (!request.auth!.user.isOwner) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: 'Only the group owner can manage desktop update releases.',
        } satisfies ApiErrorBody);
      }
      return {
        updatesDir,
        current: readCurrentManifest(updatesDir),
      };
    },
  );

  app.post(
    '/admin/desktop-updates',
    { preHandler: requireSession, bodyLimit: UPLOAD_BODY_LIMIT },
    async (request, reply) => {
      if (!request.auth!.user.isOwner) {
        return reply.code(403).send({
          code: 'FORBIDDEN',
          message: 'Only the group owner can publish desktop update releases.',
        } satisfies ApiErrorBody);
      }
      const parsed = publishBody.safeParse(request.body);
      if (!parsed.success || !parseSemver(parsed.data.version)) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Provide a valid semantic version, safe filename, and base64 installer payload.',
        } satisfies ApiErrorBody);
      }
      const bytes = Buffer.from(parsed.data.contentBase64.replace(/\s+/g, ''), 'base64');
      if (bytes.byteLength === 0) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Installer payload cannot be empty.',
        } satisfies ApiErrorBody);
      }

      mkdirSync(updatesDir, { recursive: true });
      const resolvedDir = path.resolve(updatesDir);
      const artifactPath = path.resolve(resolvedDir, parsed.data.fileName);
      if (!artifactPath.startsWith(`${resolvedDir}${path.sep}`)) {
        return reply.code(400).send({
          code: 'VALIDATION_FAILED',
          message: 'Unsafe installer filename.',
        } satisfies ApiErrorBody);
      }

      writeFileSync(artifactPath, bytes);
      const sha512 = createHash('sha512').update(bytes).digest('base64');
      const manifest: GenericUpdateManifest = {
        version: parsed.data.version.trim(),
        path: parsed.data.fileName,
        sha512,
        size: bytes.byteLength,
        releaseDate: new Date().toISOString(),
        ...(parsed.data.releaseNotes?.trim() ? { releaseNotes: parsed.data.releaseNotes.trim() } : {}),
        files: [
          {
            url: parsed.data.fileName,
            sha512,
            size: bytes.byteLength,
          },
        ],
      };
      writeFileSync(manifestPath(updatesDir), formatGenericUpdateManifest(manifest), 'utf8');

      return reply.code(201).send({
        ok: true,
        manifest,
        feedUrlPath: '/updates',
      });
    },
  );
}
