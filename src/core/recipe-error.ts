export class RecipeError extends Error {
  constructor(readonly path: string, reason: string) {
    super(path + ': ' + reason);
    this.name = 'RecipeError';
  }
}
