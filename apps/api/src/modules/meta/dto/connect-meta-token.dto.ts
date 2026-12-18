import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';

export class ConnectMetaTokenDto {
  @IsString()
  @Length(20, 1024)
  @Matches(/^\S+$/, { message: 'Access token must not contain spaces or line breaks' })
  accessToken!: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  label?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  userId?: string;

  @IsOptional()
  @IsBoolean()
  grantAllAdsManagers?: boolean;
}
