import { useThings } from '../../state/hooks';
import { AreasSettings } from './AreasSettings';

// The live "Areas" section: `AreasSettings` wired to the store's area actions (AF5).

export function AreasSettingsLive() {
  const { data, actions } = useThings();

  return (
    <AreasSettings
      tags={data.tags}
      onRename={actions.setTagName}
      onReorder={actions.reorderAreas}
      onDemote={id => actions.setTagIsArea(id, false)}
      onPromote={id => actions.setTagIsArea(id, true)}
      onCreate={name => actions.createArea(name)}
    />
  );
}

export default AreasSettingsLive;
