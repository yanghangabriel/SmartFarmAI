import type { ApiError } from '@smartfarm/contracts';
import type { ErrorRequestHandler, Request, Response } from 'express';

export class ApiProblem extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiError['error']['code'],
    message: string,
  ) {
    super(message);
  }
}

export function notFound(
  _request: Request,
  response: Response<ApiError>,
): void {
  response
    .status(404)
    .json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
}

export const handleError: ErrorRequestHandler = (
  error: unknown,
  _request,
  response: Response<ApiError>,
  next,
) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiProblem) {
    if (error.status === 401) response.set('WWW-Authenticate', 'Bearer');
    response
      .status(error.status)
      .json({ error: { code: error.code, message: error.message } });
    return;
  }

  if (typeof error === 'object' && error && 'type' in error) {
    if (error.type === 'entity.parse.failed') {
      response.status(400).json({
        error: { code: 'BAD_REQUEST', message: 'Invalid JSON body.' },
      });
      return;
    }
    if (error.type === 'entity.too.large') {
      response.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body is too large.',
        },
      });
      return;
    }
    if (
      error.type === 'encoding.unsupported' ||
      error.type === 'charset.unsupported'
    ) {
      response.status(415).json({
        error: {
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Unsupported request body encoding.',
        },
      });
      return;
    }
  }

  console.error('Unexpected API error', error);
  response.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
  });
};
