/** Starter content for new diagrams ("New diagram" dialog). */

export interface Template {
  id: string;
  label: string;
  content: (name: string) => string;
}

/** `@startuml <name>` only when the name is a plain word (PlantUML id). */
const start = (name: string) => {
  const id = name.trim().replace(/\s+/g, '-');
  return /^[\w.-]+$/.test(id) ? `@startuml ${id}` : '@startuml';
};

export const TEMPLATES: readonly Template[] = [
  {
    id: 'sequence',
    label: 'Sequence',
    content: (name) => `${start(name)}
actor User
participant App

User -> App : request
App --> User : response
@enduml
`,
  },
  {
    id: 'class',
    label: 'Class',
    content: (name) => `${start(name)}
class Order {
  +id: string
  +total(): number
}
class Customer

Customer "1" -- "*" Order
@enduml
`,
  },
  {
    id: 'activity',
    label: 'Activity',
    content: (name) => `${start(name)}
start
:Receive order;
if (In stock?) then (yes)
  :Ship;
else (no)
  :Back-order;
endif
stop
@enduml
`,
  },
  {
    id: 'c4',
    label: 'C4 context',
    content: (name) => `${start(name)}
!include <C4/C4_Context>

Person(user, "User")
System(system, "System")

Rel(user, system, "Uses")
@enduml
`,
  },
  {
    id: 'blank',
    label: 'Blank',
    content: (name) => `${start(name)}

@enduml
`,
  },
];
