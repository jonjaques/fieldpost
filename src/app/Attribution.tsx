import { surveyById } from '../viewer/surveys';
import { useViewerStore } from './viewer';

export function Attribution() {
  const surveyId = useViewerStore((state) => state.surveyId);
  return (
    <p className="pointer-events-auto max-w-[55%] sm:max-w-md rounded-md bg-background/60 px-2 py-1 text-right text-[0.6875rem] leading-snug text-muted-foreground backdrop-blur-sm">
      Roman images: NASA, STScI, Caltech/IPAC. Backdrop {surveyById(surveyId).attribution}, served by
      CDS.
    </p>
  );
}
