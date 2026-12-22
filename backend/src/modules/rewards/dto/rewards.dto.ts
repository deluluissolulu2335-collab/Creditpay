import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreatePayoutRequestDto {
  @Matches(/^[1-9]\d*$/, { message: 'amountMinor must be a positive integer string in minor units.' })
  amountMinor!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  destinationLabel?: string;

  @IsString()
  @MaxLength(128)
  idempotencyKey!: string;
}
