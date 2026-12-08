import { z } from "zod";

export const placeIdSchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9_-]+$/);
export const searchSchema = z.strictObject({
  company_id: z.uuid(),
  name: z.string().trim().min(2, "Informe o nome comercial.").max(160),
  location: z.string().trim().min(2, "Informe a cidade e o estado.").max(160),
});
export const detailsSchema = z.strictObject({
  company_id: z.uuid(),
  place_id: placeIdSchema,
  selection_token: z.uuid(),
  confirmed: z.literal(true),
});
export type SearchInput = z.input<typeof searchSchema>;
export type DetailsInput = z.input<typeof detailsSchema>;
const localized = z.object({ text: z.string().max(5000).optional() });
const attribution = z.object({
  provider: z.string().max(1000).optional(),
  providerUri: z.string().max(2048).optional(),
});
export const placeReplySchema = z.object({
  id: placeIdSchema,
  displayName: localized.optional(),
  formattedAddress: z.string().max(5000).optional(),
  primaryType: z.string().max(200).optional(),
  primaryTypeDisplayName: localized.optional(),
  nationalPhoneNumber: z.string().max(100).optional(),
  websiteUri: z.string().max(2048).optional(),
  regularOpeningHours: z
    .object({
      weekdayDescriptions: z.array(z.string().max(1000)).max(14).optional(),
    })
    .optional(),
  rating: z.number().min(0).max(5).optional(),
  userRatingCount: z.number().int().nonnegative().optional(),
  googleMapsUri: z.string().max(2048).optional(),
  businessStatus: z.string().max(100).optional(),
  attributions: z.array(attribution).max(50).optional(),
});
export const searchReplySchema = z.object({
  places: z.array(placeReplySchema).max(20).default([]),
});
export type Attribution = { provider: string; uri: string | null };
export type Candidate = {
  placeId: string;
  name: string | null;
  address: string | null;
  attributions: Attribution[];
};
export type PlaceDetails = Candidate & {
  category: string | null;
  phone: string | null;
  website: string | null;
  hours: string[];
  rating: number | null;
  ratingCount: number | null;
  mapsUrl: string | null;
  businessStatus: string | null;
};
export type PlacesCode =
  | "CONFLICT"
  | "NOT_CONFIGURED"
  | "DISABLED"
  | "LIMITER_REQUIRED"
  | "VALIDATION"
  | "SESSION_EXPIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "COMPANY_ARCHIVED"
  | "CONFIRMATION_REQUIRED"
  | "RATE_LIMIT"
  | "DUPLICATE"
  | "AUTHENTICATION"
  | "BILLING_OR_PERMISSION"
  | "QUOTA"
  | "UNAVAILABLE";
export class PlacesError extends Error {
  constructor(
    public readonly code: PlacesCode,
    message: string,
  ) {
    super(message);
  }
}
export type PlacesResult<T> =
  | { success: true; data: T }
  | { success: false; code: PlacesCode; message: string };
export type SearchResult = {
  candidates: Candidate[];
  selectionToken: string;
  queriedAt: string;
};
export type DetailsResult = { place: PlaceDetails; queriedAt: string };
