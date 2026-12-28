import { SportPageTemplate } from "@/components/sport-page";
import { sportMetadata } from "@/lib/sport-pages";
import { BADMINTON_PAGE } from "@/lib/badminton-page";

export const metadata = sportMetadata(BADMINTON_PAGE);

export default function Page() {
  return <SportPageTemplate page={BADMINTON_PAGE} />;
}
