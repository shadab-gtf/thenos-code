import type { OfficialOptimizationSource } from "../types/intelligence";

export const officialOptimizationSources: readonly OfficialOptimizationSource[] = [
  {
    domain: "next",
    title: "Next.js Server and Client Components",
    url: "https://nextjs.org/docs/app/getting-started/server-and-client-components",
    principles: [
      "Keep pages and layouts server-first by default.",
      "Use Client Components only for state, event handlers, effects, browser APIs, or custom hooks.",
      "Use Server Components to fetch data, protect secrets, and reduce browser JavaScript."
    ]
  },
  {
    domain: "next",
    title: "Next.js Image Optimization",
    url: "https://nextjs.org/docs/app/getting-started/images",
    principles: [
      "Use the framework image component where available.",
      "Reserve image layout dimensions to prevent CLS.",
      "Prioritize only above-the-fold critical images."
    ]
  },
  {
    domain: "next",
    title: "Next.js Lazy Loading",
    url: "https://nextjs.org/docs/app/guides/lazy-loading",
    principles: [
      "Defer non-critical Client Components and heavy libraries.",
      "Split route-level experiences before interaction-heavy or media-heavy surfaces reach the initial chunk."
    ]
  },
  {
    domain: "gsap",
    title: "GSAP ScrollTrigger",
    url: "https://gsap.com/docs/v3/Plugins/ScrollTrigger/",
    principles: [
      "Create ScrollTriggers in route order and refresh only when DOM measurements change.",
      "Prefer transform and opacity timelines for compositor-friendly motion.",
      "Clean up ScrollTrigger instances so listeners and pin changes do not leak."
    ]
  },
  {
    domain: "gsap",
    title: "GSAP React context and cleanup",
    url: "https://gsap.com/docs/v3/GSAP/gsap.context%28%29",
    principles: [
      "Scope animations to a context or React hook so timelines can be reverted.",
      "Avoid leaving route-level animations alive after component unmount."
    ]
  },
  {
    domain: "lenis",
    title: "Lenis README",
    url: "https://github.com/darkroomengineering/lenis",
    principles: [
      "Call lenis.raf(time) from one animation loop.",
      "Destroy Lenis instances when a route-level smooth scroll surface unmounts.",
      "Avoid allowNestedScroll unless necessary because it checks the DOM tree on scroll."
    ]
  },
  {
    domain: "motion",
    title: "Motion LazyMotion",
    url: "https://motion.dev/docs/react-lazy-motion",
    principles: [
      "Use LazyMotion and the m component to reduce the initial Motion bundle.",
      "Lazy-load feature bundles when animation is not needed for first paint."
    ]
  },
  {
    domain: "motion",
    title: "Motion layout animations",
    url: "https://motion.dev/docs/react-layout-animations",
    principles: [
      "Layout animations use transforms for high performance.",
      "Use layoutScroll for scrollable containers and layoutRoot for fixed containers.",
      "Use LayoutGroup when related layout animations need synchronized measurement."
    ]
  },
  {
    domain: "three",
    title: "Three.js cleanup",
    url: "https://threejs.org/manual/en/cleanup.html",
    principles: [
      "Dispose geometries, materials, and textures when no longer used.",
      "Cancel render loops when a scene unmounts."
    ]
  },
  {
    domain: "three",
    title: "Three.js optimizing lots of objects",
    url: "https://threejs.org/manual/en/optimize-lots-of-objects.html",
    principles: [
      "Reduce draw-call pressure by merging geometry or using instanced rendering.",
      "Avoid large scene graph node counts when repeated geometry can be batched."
    ]
  },
  {
    domain: "three",
    title: "Three.js InstancedMesh",
    url: "https://threejs.org/docs/api/en/objects/InstancedMesh",
    principles: [
      "Use InstancedMesh for many objects sharing geometry and material.",
      "Dispose instanced resources when the scene is no longer used."
    ]
  },
  {
    domain: "react",
    title: "React render and commit",
    url: "https://react.dev/learn/render-and-commit",
    principles: [
      "Avoid unnecessary renders by keeping state local and render work small.",
      "Keep rendering pure and move side effects into effects or server/data layers."
    ]
  },
  {
    domain: "redux",
    title: "Redux writing logic with thunks",
    url: "https://redux.js.org/usage/writing-logic-thunks",
    principles: [
      "Use thunks for async logic and side effects outside UI components.",
      "Prefer createAsyncThunk or RTK Query where caching, invalidation, and request lifecycle state matter."
    ]
  }
];
