/** Reads the endpoint's `/models` listing, which names each model's context window and list prices. */
import { Effect, Option, Schema } from 'effect';

const PriceText = Schema.OptionFromOptionalKey(Schema.String);
const OtherFields = Schema.Record(Schema.String, Schema.Unknown);

const PricingFields = Schema.Struct({
  completion: PriceText,
  input_cache_read: PriceText,
  input_cache_write: PriceText,
  prompt: PriceText,
});

const Pricing = Schema.StructWithRest(PricingFields, [OtherFields]);
const ContextLength = Schema.OptionFromOptionalKey(Schema.Number);
const OptionalPricing = Schema.OptionFromOptionalKey(Pricing);
const OptionalMandatory = Schema.OptionFromOptionalNullOr(Schema.Boolean);
const EffortList = Schema.Array(Schema.String);
const OptionalEfforts = Schema.OptionFromOptionalNullOr(EffortList);

const ReasoningFields = Schema.Struct({
  mandatory: OptionalMandatory,
  supported_efforts: OptionalEfforts,
});

const Reasoning = Schema.StructWithRest(ReasoningFields, [OtherFields]);
const OptionalReasoning = Schema.OptionFromOptionalNullOr(Reasoning);

const ListedModelFields = Schema.Struct({
  context_length: ContextLength,
  id: Schema.String,
  pricing: OptionalPricing,
  reasoning: OptionalReasoning,
});

const ListedModel = Schema.StructWithRest(ListedModelFields, [OtherFields]);
const ListedModels = Schema.Array(ListedModel);
const ListingFields = Schema.Struct({ data: ListedModels });
const Listing = Schema.StructWithRest(ListingFields, [OtherFields]);

type Listing = typeof Listing.Type;

/** One model of the listing. Prices are dollars per token, as strings. */
export type ListedModel = typeof ListedModel.Type;

const decodeListing = Schema.decodeUnknownOption(Listing, { onExcessProperty: 'error' });

/** Input of `readModelListing`. */
type ReadModelListingInput = { readonly baseUrl: string; readonly key: string };

/** Fetches and decodes the listing. A listing that does not decode reads as empty. */
export async function readModelListing({ baseUrl, key }: ReadModelListingInput): Promise<readonly ListedModel[]> {
  const headers = { authorization: `Bearer ${key}` };
  const url = `${baseUrl}/models`;
  const response = await fetch(url, { headers });
  const reading = Effect.promise(async () => await response.json());
  const body: unknown = await Effect.runPromise(reading);
  const decoded: Option.Option<Listing> = decodeListing(body);

  if (Option.isNone(decoded)) {
    return [];
  }

  return decoded.value.data;
}
