// Only the controlled website campaign shared by Google Search and Maps.
export const PROFILE_CAMPAIGN = "google_business_profile";
export const PROFILE_VISIT_COOKIE = "slugger_gbp";
export function isProfileVisit(params: URLSearchParams): boolean {
  const exact = (key: string, value: string) => {
    const entries = params.getAll(key);
    return entries.length === 1 && entries[0] === value;
  };
  return exact("utm_source", "google") && exact("utm_medium", "organic") &&
    exact("utm_campaign", PROFILE_CAMPAIGN);
}

const firstSource = "Google (organic / " + PROFILE_CAMPAIGN + ") → homepage";
const recentSource = "Google Business Profile · first visit via ";
const labPrefix = "AI Design Lab · ";

export function designSource(first: string | null, recentProfile: boolean, ai: boolean) {
  const source = recentProfile && first !== firstSource
    ? recentSource + (first || "unknown")
    : first;
  return ai ? (source ? (labPrefix + source).slice(0, 200) : "AI Design Lab") : source?.slice(0, 200) ?? null;
}

type Submission = {
  source: string | null;
  designFeeWaivedReason: string | null;
  createdAt: Date;
};

// One row per saved customer submission, regardless of later status changes.
// Staff can also convert a lab visitor to a row without a customer submission.
export function profileSubmissions<T extends Submission>(requests: T[], now: Date) {
  const since = now.getTime() - 28 * 86_400_000;
  const matches = requests.filter(row => {
    if (row.designFeeWaivedReason !== "no_fee" && row.designFeeWaivedReason !== "returning_customer") return false;
    const source = row.source?.startsWith(labPrefix) ? row.source.slice(labPrefix.length) : row.source;
    return source === firstSource || source?.startsWith(recentSource);
  });
  return { matches, last28: matches.filter(row => row.createdAt.getTime() >= since && row.createdAt <= now).length };
}
