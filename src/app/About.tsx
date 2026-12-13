import { InfoIcon } from 'lucide-react';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { TOUCH_TARGET } from '@/lib/utils';
import { ABOUT, DESCRIPTOR, INDEPENDENCE, RELEASE_DATE } from '../../shared/brand';
import { CATALOG_LAYERS } from '../../shared/catalog';

/** Whether the catalog holds Hubble or Webb images yet, which About then describes and credits. */
const HAS_ESA = CATALOG_LAYERS.some((layer) => layer !== 'roman');

/** What Fieldpost is, how to move around, and where the pictures come from. */
export function About() {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="About Fieldpost" className={TOUCH_TARGET}>
            <InfoIcon />
          </Button>
        }
      />
      <PopoverContent
        ref={popup}
        initialFocus={popup}
        align="start"
        sideOffset={8}
        tabIndex={0}
        className="focus-ring w-80 max-w-[min(var(--available-width),100vw-2rem)] wrap-anywhere"
      >
        <PopoverHeader>
          <div className="flex items-start gap-1">
            <PopoverTitle>{DESCRIPTOR}</PopoverTitle>
            <PopoverClose label="Close About" />
          </div>
          <PopoverDescription>{ABOUT}</PopoverDescription>
        </PopoverHeader>
        <Separator />
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs leading-relaxed">
          <dt className="text-muted-foreground">Images</dt>
          <dd>
            Roman’s first images, released {RELEASE_DATE}
            {HAS_ESA && ', with Hubble and Webb images of the same fields'}. Each sits at its true position and
            rotation on the sky.
          </dd>
          <dt className="text-muted-foreground">Moving</dt>
          <dd>Drag to look around. Scroll or pinch to zoom. Arrow keys pan, and + and − zoom.</dd>
          <dt className="text-muted-foreground">Sources</dt>
          <dd>
            Roman images by NASA, STScI and Caltech/IPAC.
            {HAS_ESA &&
              ' Hubble and Webb images by ESA/Hubble and ESA/Webb under CC BY 4.0. Fieldpost cut them into tiles from ESA’s full-size originals and placed them by ESA’s published coordinates.'}{' '}
            Sky backdrops from 2MASS, DSS2 and Gaia DR3, served by CDS, Strasbourg. Credits for each image are listed
            with it. {INDEPENDENCE}
          </dd>
        </dl>
      </PopoverContent>
    </Popover>
  );
}
