import { OuterwearPageTemplate } from "@/components/outerwear-page";
import { JACKETS_PAGE, outerwearMetadata } from "@/lib/outerwear-pages";

export const metadata = outerwearMetadata(JACKETS_PAGE);

export default function CustomJacketsPage() {
  return <OuterwearPageTemplate page={JACKETS_PAGE} />;
}
