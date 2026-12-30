import type { ProviderPriceService } from "./providerPriceUnit";

/**
 * Closed-beta provider-selectable services and pricing fields after migrations.
 * Slug is the keep key; update here when catalog pricing changes.
 */
export const LAUNCH_PROVIDER_SERVICES: Array<
  ProviderPriceService & { slug: string; categorySlug: string; expectedUnitKey: string }
> = [
  {
    slug: "hourly-babysitting",
    categorySlug: "babysitting",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.hourUnit",
  },
  {
    slug: "full-day-babysitting",
    categorySlug: "babysitting",
    pricing_model: "fixed",
    duration_min: 480,
    fixed_start_time: null,
    expectedUnitKey: "packages.fullDayUnit",
  },
  {
    slug: "overnight-babysitting",
    categorySlug: "babysitting",
    pricing_model: "fixed",
    duration_min: 360,
    fixed_start_time: "18:00:00",
    expectedUnitKey: "packages.overnightUnit",
  },
  {
    slug: "homework-support",
    categorySlug: "tutoring",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.sessionUnit",
  },
  {
    slug: "school-subject-tutoring",
    categorySlug: "tutoring",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.sessionUnit",
  },
  {
    slug: "language-tutoring",
    categorySlug: "tutoring",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.sessionUnit",
  },
  {
    slug: "quran-lessons",
    categorySlug: "quran",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.sessionUnit",
  },
  {
    slug: "music-lessons",
    categorySlug: "music",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.sessionUnit",
  },
  {
    slug: "language-learning",
    categorySlug: "languages",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.sessionUnit",
  },
  {
    slug: "elderly-companionship",
    categorySlug: "elderly-care",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.hourUnit",
  },
  {
    slug: "elderly-daily-assistance",
    categorySlug: "elderly-care",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.hourUnit",
  },
  {
    slug: "elderly-overnight-assistance",
    categorySlug: "elderly-care",
    pricing_model: "fixed",
    duration_min: 720,
    fixed_start_time: "18:00:00",
    expectedUnitKey: "packages.timedNextDayUnit",
  },
  {
    slug: "elderly-doctor-escort",
    categorySlug: "elderly-care",
    pricing_model: "hourly",
    duration_min: 60,
    fixed_start_time: null,
    expectedUnitKey: "pricePicker.hourUnit",
  },
];
