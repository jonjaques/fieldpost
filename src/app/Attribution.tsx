import { imageCredits } from '../../shared/brand';
import { CATALOG_LAYERS } from '../../shared/catalog';
import { surveyById } from '../viewer/surveys';
import { useViewerStore } from './viewer';

/** Who made what is on screen: each switched-on layer's images, then the backdrop. Each image's full credit is in the panel. */
export function Attribution({ compact = false }: { compact?: boolean }) {
  const surveyId = useViewerStore((state) => state.surveyId);
  const layers = useViewerStore((state) => state.layers);
  const credits = imageCredits(CATALOG_LAYERS.filter((layer) => layers.has(layer)));
  return (
    <p
      className={
        compact
          ? 'text-xs leading-relaxed text-muted-foreground'
          : 'pointer-events-auto max-w-md rounded-md bg-background px-2 py-1 text-right text-[0.6875rem] leading-snug text-muted-foreground'
      }
    >
      {credits && `${credits} `}Backdrop {surveyById(surveyId).attribution}, served by CDS.
    </p>
  );
}
