import { ElementFullscreenController, type FullscreenDocument } from "./element-fullscreen";

export class IslandFullscreenController extends ElementFullscreenController {
  constructor(document: FullscreenDocument & Pick<Document, "documentElement">, onChange: (expanded: boolean) => void) {
    super(document, document.documentElement, onChange);
  }
}
