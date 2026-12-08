import { formatAngle, formatDec, formatRa } from '../sky/coords';
import { useViewerStore } from './viewer';

/** Where the view is pointed and how wide it is, in the units astronomers use. */
export function Readout() {
  const frame = useViewerStore((state) => state.frame);
  if (!frame) return <div />;

  // Finer zoom earns more digits: tenths of an arcsecond once the field is under a degree.
  const fine = frame.fov < 1;
  return (
    <dl className="pointer-events-auto grid shrink-0 grid-cols-[auto_auto] items-baseline gap-x-3 gap-y-0.5 rounded-lg border bg-background px-3 py-2 font-mono text-xs leading-normal whitespace-nowrap text-foreground tabular-nums shadow-lg shadow-black/40">
      <dt className="text-muted-foreground">RA</dt>
      <dd>{formatRa(frame.ra, fine ? 2 : 0)}</dd>
      <dt className="text-muted-foreground">Dec</dt>
      <dd>{formatDec(frame.dec, fine ? 1 : 0)}</dd>
      <dt className="text-muted-foreground">Field</dt>
      <dd>{formatAngle(frame.fov)}</dd>
      {frame.nativeScale !== null && (
        <>
          <dt className="text-muted-foreground">Zoom</dt>
          <dd title="100% is one Roman pixel per screen pixel">{formatZoom(frame.nativeScale)}</dd>
        </>
      )}
    </dl>
  );
}

/** Zoom relative to Roman's own pixels: 100% is one image pixel per screen pixel. */
function formatZoom(scale: number): string {
  const percent = scale * 100;
  if (percent >= 10) return `${percent.toFixed(0)}%`;
  if (percent >= 1) return `${percent.toFixed(1)}%`;
  return 'under 1%';
}
