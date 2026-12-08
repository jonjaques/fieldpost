import { InfoIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { TOUCH_TARGET } from '@/lib/utils';
import { ABOUT, DESCRIPTOR, INDEPENDENCE, RELEASE_DATE } from '../../shared/brand';

/** What Fieldpost is, how to move around, and where the pictures come from. */
export function About() {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="About Fieldpost" className={TOUCH_TARGET}>
            <InfoIcon />
          </Button>
        }
      />
      <PopoverContent align="start" sideOffset={8} className="w-80 max-w-[calc(100vw-2rem)]">
        <PopoverHeader>
          <PopoverTitle>{DESCRIPTOR}</PopoverTitle>
          <PopoverDescription>{ABOUT}</PopoverDescription>
        </PopoverHeader>
        <Separator />
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs leading-relaxed">
          <dt className="text-muted-foreground">Images</dt>
          <dd>
            Roman’s first images, released {RELEASE_DATE}. Each sits at its true position and rotation on the sky.
          </dd>
          <dt className="text-muted-foreground">Moving</dt>
          <dd>Drag to look around. Scroll or pinch to zoom. Arrow keys pan, and + and − zoom.</dd>
          <dt className="text-muted-foreground">Sources</dt>
          <dd>
            Roman images by NASA, STScI and Caltech/IPAC. Sky backdrops from 2MASS, DSS2 and Gaia DR3, served by
            CDS, Strasbourg. Credits for each image are listed with it. {INDEPENDENCE}
          </dd>
        </dl>
      </PopoverContent>
    </Popover>
  );
}
