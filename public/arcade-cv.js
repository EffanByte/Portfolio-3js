// The CV in the notebook the player reads in the corridor, from
// /cv/Effan-Shakeel-CV.pdf. The phone number is left off these pages on
// purpose; the PDF itself still has it.
const arcadeCv = {
  pdf: '/cv/Effan-Shakeel-CV.pdf',
  name: 'Effan Shakeel',
  title: 'Gameplay Programmer | AI, Multiplayer & Real-Time Graphics',
  location: 'Lahore, Pakistan',
  contact: [
    { label: 'effanbyte@gmail.com', url: 'mailto:effanbyte@gmail.com' },
    { label: 'GitHub', url: 'https://github.com/EffanByte' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/effan-shakeel-42a58721a/' }
  ],
  skills: [
    ['Languages', 'C#, C++, GLSL, HLSL'],
    ['Game / Graphics', 'Unity, Unity Tilemaps, Cinemachine, PlayroomKit, Unity Terrain, Shadergraph'],
    ['Tools', 'Git, Clickup, Trello']
  ],
  experience: [
    {
      role: 'Game Developer (Contract)', place: 'Aethagon Interactive Solutions', dates: 'Mar 2026 – Sep 2026',
      points: ['Developed gameplay systems, NPC crowd behaviors, and interactive UI for a confidential 3D simulation. Built editor tools for procedural environments and scene setup, and refined animation, lighting, and runtime performance.']
    },
    {
      role: 'Unity Developer', place: 'AstroApe Studios', dates: 'Aug 2025 – Present',
      points: [
        'Developed AI NPC controllers for more than 40 enemy characters, a player controller with combat animations, and more than 30 items with different effects. Implemented inventory, gacha, shop, achievement, interaction, UI, and progression systems.',
        'Implemented A* pathfinding and enemy navigation, wave-based spawning and progression, turret targeting, projectile behavior, tower upgrades, and in-game resource and economy systems.'
      ],
      links: [
        { label: 'Eclipside', url: 'https://github.com/EffanByte/Eclipside' },
        { label: 'Tower Defense Game', url: 'https://github.com/EffanByte/Tower-Defense-Game' }
      ]
    },
    {
      role: 'Game Graphics Researcher', place: 'CGARP, University of Washington', dates: 'Started Aug 2025',
      points: ['Researched methods for collecting per-stroke data in 2D drawing software and prototyped functionality to capture artist input.']
    },
    {
      role: 'Game Tools Programmer Intern', place: 'Grayhat Developers', dates: 'Jun 2025 – Aug 2025',
      points: [
        'Integrated peer-to-peer multiplayer with PlayroomKit for Escape the Infected. Worked on up-to-four-player sessions, player and gameplay-state synchronization, and networked interactions for Coffee Cataclysm.',
        'Packaged PlayroomKit for distribution through Unity Package Manager and built an SSH tool to initiate Unity builds on remote development machines.'
      ],
      links: [
        { label: 'Escape the Infected', url: 'https://github.com/EffanByte/Escape-the-Infected' },
        { label: 'Coffee Cataclysm', url: 'https://github.com/EffanByte/Coffee-Cataclysm' },
        { label: 'Remote Build Tool', url: 'https://github.com/EffanByte/Unity-Remote-SSH-Builds' }
      ]
    },
    {
      role: 'Game Programmer Intern', place: 'Mindstorm Labs', dates: 'Jun 2024 – Aug 2024',
      points: ['Implemented slingshot mechanics and physics puzzles for Starship Sling. Worked on gameplay animations, object spawning, and iterative testing.']
    }
  ],
  projects: [
    {
      name: 'Adaptive Enemy Framework', stack: 'Unity · C# · ML-Agents',
      text: 'Implemented a Unity enemy AI pipeline with finite-state controllers and ML-Agents observation, action, and reward integration. Connected demonstration processing and style critics to the workflow, and integrated opponent modeling and runtime inference.',
      links: [
        { label: 'GitHub', url: 'https://github.com/EffanByte/FYP-Paper-Ready' },
        { label: 'Demo', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7477351551519551489/' }
      ]
    },
    {
      name: 'Real-Time Water Renderer', stack: 'C++ · OpenGL · GLSL',
      text: 'Implemented layered sine-wave displacement, computed surface normals, and applied ambient, diffuse, and Blinn–Phong lighting to a procedural water surface.',
      links: [
        { label: 'GitHub', url: 'https://github.com/EffanByte/Water-Generator' },
        { label: 'Demo', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7302025719201558528/' }
      ]
    },
    {
      name: 'Custom Cloth Simulation', stack: 'Unity · C#',
      text: 'Experimented with a mass-spring cloth model using structural, shear, and bending constraints, with force integration, wind, and procedural mesh updates.',
      links: [{ label: 'GitHub', url: 'https://github.com/EffanByte/ClothFluid' }]
    },
    {
      // The PDF's GitHub link here points at the cloth repository, so it is left off.
      name: 'Procedural Terrain Generator', stack: 'OpenGL · GLSL · C++',
      text: 'Implemented a two-pass procedural terrain generator in C++ using multi-octave Perlin noise and triangular fuzzy membership functions to vary elevation and roughness across plains, hills, and mountains.',
      links: []
    }
  ],
  education: { degree: 'Bachelor of Computer Science', detail: 'NUST | CGPA: 3.25/4 | Aug 2022 – May 2026' }
};
