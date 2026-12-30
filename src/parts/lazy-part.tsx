import { type ComponentType, lazy, Suspense } from "react";
import { loadPart, type PartName } from "./load-part";

// eslint-disable-next-line react-refresh/only-export-components -- one empty line of a component, not worth a file
const Nothing = () => null;

/**
 * A component out of a file of its own. While it is on its way nothing stands there; if it does not come, `instead`
 * does, and what is already on the page stays.
 */
export function lazyPart<M, P extends object>(
  name: PartName, load: () => Promise<M>, pick: (module: M) => ComponentType<P>, instead: ComponentType<P> = Nothing,
): ComponentType<P> {
  const Part: ComponentType<P> = lazy(() => loadPart(name, load).then(pick, () => instead).then((component) => ({ default: component })));
  return function LazyPart(props: P) {
    return <Suspense fallback={null}><Part {...props} /></Suspense>;
  };
}
