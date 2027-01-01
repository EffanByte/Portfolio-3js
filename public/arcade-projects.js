// Edit the summary and paragraphs here to update each project's explanation.
// Titles match the GIF filenames in public/project-gifs. Each GIF also needs
// a first-frame PNG of the same name in public/project-stills (see performance.md).
// Optional link: { url, label } adds a button under the summary, e.g. a play link.
const arcadeProjects = [
  {
    id: 'water-renderer',
    title: 'Water Renderer',
    file: 'Water Renderer.gif',
    category: 'Graphics experiment',
    links: [
      { label: 'GitHub', url: 'https://github.com/EffanByte/Water-Generator' },
      { label: 'Demo', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7302025719201558528/' }
    ],
    summary: 'Procedural waves brought to life with surface lighting.',
    paragraphs: [
      'Implemented procedural water movement with layered sine waves and calculated surface normals for lighting.',
      'Applied ambient, diffuse and Blinn–Phong lighting to render the moving surface.'
    ]
  },
  {
    id: 'starship-sling',
    title: 'Starship Sling',
    file: 'Starship Sling.gif',
    // The GIF is already at the portrait frame's size and runs everywhere, unlike WebM autoplay.
    detailPreview: 'gif',
    category: 'Arcade game',
    link: { url: 'https://effanbyte.itch.io/starship-sling', label: 'Play it on itch.io' },
    summary: 'A physics-driven space game built around slingshot puzzles.',
    paragraphs: [
      'Implemented slingshot gameplay and physics-based puzzles, with animations and object spawning to bring each encounter to life.',
      'Developed the game iteratively as part of a game jam.'
    ]
  },
  {
    id: 'reinforcement-learning-agent',
    title: 'Adaptive Enemy Framework',
    file: 'Reinforcement Learning Trained AI Agent.gif',
    category: 'Game AI research',
    links: [
      { label: 'GitHub', url: 'https://github.com/EffanByte/FYP-Paper-Ready' },
      { label: 'Demo', url: 'https://www.linkedin.com/feed/update/urn:li:activity:7477351551519551489/' }
    ],
    summary: 'A Unity enemy AI pipeline combining learned and style-conditioned behaviour.',
    paragraphs: [
      'Researched reinforcement and imitation learning, then implemented a Unity-integrated AI pipeline with enemy state machines, controllers and attack execution. Integrated ML-Agents observations, actions, rewards and episode handling.',
      'Connected demonstration processing and aggressive/defensive style critics to learning, opponent modelling and runtime inference. Coordinated the three-person FYP team and shared progress with the supervisor.'
    ]
  },
  {
    id: 'cloth-simulator',
    title: 'Cloth Simulator',
    file: 'Cloth Simulator.gif',
    category: 'Physics experiment',
    summary: 'A custom mass-spring cloth model with constraints and wind.',
    paragraphs: [
      'Built a custom mass-spring cloth model using structural, shear and bending constraints.',
      'Applied force integration and wind to drive the simulation, with procedural mesh updates showing the cloth in motion.'
    ]
  },
  {
    id: 'terrain-generator',
    title: 'Terrain Generator',
    file: 'Terrain Generator.gif',
    category: 'World-building tool',
    summary: 'Interactive procedural terrain shaped by noise and fuzzy logic.',
    paragraphs: [
      'Built an interactive OpenGL terrain renderer using Perlin noise and related procedural-generation techniques.',
      'Applied fuzzy logic and domain warping to shape generated terrain.'
    ]
  },
  {
    id: 'tower-defense',
    title: 'Tower Defense',
    file: 'Tower.gif',
    detailPreview: 'gif',
    category: 'Tower defense game',
    summary: 'Build and upgrade defenses to hold back waves of enemies.',
    paragraphs: [
      'A tower defense game with procedurally generated maps, A* pathfinding for enemy navigation, and wave-based spawning and progression.',
      'Turrets target enemies and fire projectiles. Tower upgrades and in-game resource and economy systems support the defense strategy.'
    ]
  },
  {
    id: 'coffee-cataclysm',
    title: 'Coffee Cataclysm',
    file: 'Coffee.gif',
    detailPreview: 'gif',
    category: 'Multiplayer game',
    links: [{ label: 'GitHub', url: 'https://github.com/EffanByte/Coffee-Cataclysm' }],
    summary: 'A cooperative coffee-shop adventure with networked gameplay and a procedural forest.',
    paragraphs: [
      'Implemented multiplayer sessions for up to four players, synchronizing player and gameplay state. Built networked held-item interactions, coffee preparation, customer orders, and RPC-based gameplay actions.',
      'Contributed character classes, combat, enemies, weapons, and companion systems, along with chunk-based procedural forest generation and game-state transitions.'
    ]
  },
  {
    id: 'whisperwood',
    title: 'Whisperwood',
    file: 'Whisperwood.gif',
    detailPreview: 'gif',
    category: 'Visual novel',
    link: { url: 'https://rogue-6.itch.io/whisperwood', label: 'Play it on itch.io' },
    summary: 'A short interactive story about memory and childhood nostalgia, made for Arcjam 2026.',
    paragraphs: [
      'Built three of the visual novel’s scenes and implemented all of the game’s core logic in Arcweave.',
      'Designed the UI and wrote its CSS, then brought the art and recorded audio into the game. Made with a team of four.',
      'Artwork and preview images by Aiden J., the team’s lead artist and designer.'
    ]
  },
  {
    id: 'night-time-deliveries',
    title: 'Night Time Deliveries',
    file: 'Night Time Deliveries.gif',
    detailPreview: 'gif',
    category: 'Puzzle adventure',
    link: { url: 'https://nezhahah.itch.io/night-time-deliveries', label: 'Play it on itch.io' },
    summary: 'Help Holly deliver last-minute Christmas gifts through exploration and puzzles.',
    paragraphs: [
      'A cozy nighttime adventure made for Cozy Winter Jam 2026, combining exploration, puzzles, dialogue and lantern-based light mechanics.',
      'Contributed to the Unity programming for the short HTML5 puzzle and visual novel experience.'
    ]
  }
];
