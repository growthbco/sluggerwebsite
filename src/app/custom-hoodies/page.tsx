import { OuterwearPageTemplate } from "@/components/outerwear-page";
import { HOODIES_PAGE, outerwearMetadata } from "@/lib/outerwear-pages";

export const metadata = outerwearMetadata(HOODIES_PAGE);

export default function CustomHoodiesPage() {
  return <OuterwearPageTemplate page={HOODIES_PAGE} />;
}
