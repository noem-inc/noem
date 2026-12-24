import { EditorPane } from './editor/EditorPane';
import { Preview } from './preview/Preview';
import { presenting } from './preview/present';
import { AppShell } from './shell/AppShell';
import { Sidebar } from './shell/Sidebar';
import { SplitPane } from './shell/SplitPane';

export function App() {
  return (
    <AppShell sidebar={<Sidebar />}>
      <SplitPane
        id="editor-preview"
        label="Resize editor and preview"
        first={<EditorPane />}
        second={<Preview />}
        secondOnly={presenting.value}
      />
    </AppShell>
  );
}
