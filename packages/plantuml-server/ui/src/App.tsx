import { Editor } from './editor/Editor';
import { Preview } from './preview/Preview';
import { AppShell } from './shell/AppShell';
import { Sidebar } from './shell/Sidebar';
import { SplitPane } from './shell/SplitPane';

export function App() {
  return (
    <AppShell sidebar={<Sidebar />}>
      <SplitPane
        id="editor-preview"
        label="Resize editor and preview"
        first={<Editor />}
        second={<Preview />}
      />
    </AppShell>
  );
}
