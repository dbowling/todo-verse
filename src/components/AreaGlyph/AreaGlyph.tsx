import type { Tag } from '../../models/types';
import { useFlag } from '../../flags/useFlag';
import { useThings } from '../../state/hooks';
import { Icon } from '../Icon';

// AF5 (AREAS_AND_OKRS.md §3.4): the small glyph an area tag shows before its name -- in the tag field, in tag
// chips, and in the chips on rows and board cards -- so areas are recognisable among plain tags. It is the
// `tag` icon, the same one the sidebar's area headings use (AF4), kept quiet by `areas.css`. Renders nothing for
// a plain tag, and nothing at all while `area.focus` is off, so every chip is as it was. `tag.isArea` is read
// from the store when it knows the tag (a chip's `Tag` can be a moment older than a Make Area), else off `tag`.

export interface AreaGlyphProps {
  tag: Tag;
}

export function AreaGlyph({ tag }: AreaGlyphProps) {
  const flagOn = useFlag('area.focus');
  const { data } = useThings();

  if (!flagOn) {
    return null;
  }
  const isArea = data.tags.find(candidate => candidate.id === tag.id)?.isArea ?? tag.isArea;
  if (!isArea) {
    return null;
  }

  return <Icon name="tag" className="c-icon c-icon--tag c-area-glyph" aria-hidden="true" />;
}

export default AreaGlyph;
