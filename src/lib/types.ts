export type BodyType =
  'empty' | 'json' | 'text' | 'form' | 'multipart' | 'binary';

export interface BinRecord {
  id: string;
  createdAt: string;
}

export interface MultipartField {
  name: string;
  value: string;
}

export interface MultipartFileMeta {
  name: string;
  filename: string;
  type: string;
  size: number;
}

export interface MultipartBodyPayload {
  fields: MultipartField[];
  files: MultipartFileMeta[];
}

export interface BinaryBodyPayload {
  sizeBytes: number;
  contentType: string | null;
  hexPreview: string;
  truncated: boolean;
}

export interface CapturedRequest {
  id: string;
  seq: number;
  binId: string;
  method: string;
  subpath: string;
  url: string;
  queryParams: Array<[string, string]>;
  headers: Array<[string, string]>;
  contentType: string | null;
  bodyType: BodyType;
  body: string | null;
  sizeBytes: number;
  ip: string | null;
  userAgent: string | null;
  receivedAt: string;
}
