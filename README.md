# cs4411-group34-firebase
CS4411 Group 34 – Firebase Task Management Database

## Directory structure

```
task-board/
├── src/
│   ├── firebase/index.ts      Firebase initialization (shared, do not duplicate)
│   ├── components/
│   │   ├── auth/              Hassan
│   │   ├── board/             Tejveer
│   │   ├── groups/            Tejveer
│   │   ├── tasks/             Tejveer
│   │   └── common/            Tejveer
│   ├── pages/                 Tejveer
│   ├── services/              Vinesh (database), Hassan (auth), Praveen (presence)
│   ├── hooks/                 Praveen
│   ├── contexts/              Hassan
│   ├── types/                 Vinesh
│   ├── constants/             Vinesh
│   ├── utils/
│   ├── App.tsx
│   └── main.tsx
├── tests/
│   ├── security/              Hassan
│   └── integration/           Samkit
├── benchmarks/
│   ├── scripts/               Samkit
│   ├── results/               Samkit
│   └── figures/               Samkit
└── package.json

docs/
├── architecture/              Shared schema and design docs
├── report/
└── presentation/

firebase.json, .firebaserc     Firebase project configuration
firestore.rules                Firestore security rules
firestore.indexes.json         Firestore indexes
database.rules.json            Realtime Database security rules
```

See [docs/architecture/firebase-schema.md](docs/architecture/firebase-schema.md) for the Firestore schema all workstreams must follow.
