declare module 'earcut' {
  export default function earcut(
    vertices: ArrayLike<number>,
    holes?: number[] | null,
    dimensions?: number,
  ): number[];
}
