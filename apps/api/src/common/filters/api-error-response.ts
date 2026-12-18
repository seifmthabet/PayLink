export interface ApiValidationErrorItem {
  field: string;
  message: string;
}

export interface ApiErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  timestamp: string;
  path: string;
  requestId?: string;
  errors?: ApiValidationErrorItem[];
  details?: Record<string, unknown>;
}
