import { SetMetadata } from '@nestjs/common';

export const AllowApiKey = () => SetMetadata('auth:api-key', true);
export const ApiScopes = (...scopes: string[]) => SetMetadata('auth:scopes', scopes);
