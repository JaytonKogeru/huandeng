export class PptdCloseTasks {
  private pending = 0;
  private closing = false;
  private deliveryGeneration = 0;
  private renderedGeneration = 0;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  isBusy = (): boolean => this.pending > 0 || this.renderedGeneration < this.deliveryGeneration;
  renderGeneration = (): number => this.deliveryGeneration;

  awaitRender(): void {
    this.deliveryGeneration++;
    this.changed();
  }

  acknowledgeRender(generation: number): void {
    if (generation <= this.renderedGeneration) return;
    this.renderedGeneration = Math.min(generation, this.deliveryGeneration);
    this.changed();
  }
  isClosing = (): boolean => this.closing;

  setClosing(closing: boolean): void {
    if (this.closing === closing) return;
    this.closing = closing;
    this.changed();
  }

  begin(): () => void {
    if (this.closing)
      throw new Error('The Project is preparing to close. Try again after it resumes.');
    this.pending++;
    this.changed();
    let finished = false;
    return () => {
      if (finished) return;
      finished = true;
      this.pending--;
      this.changed();
    };
  }

  async run<T>(task: () => Promise<T> | T): Promise<T> {
    const finish = this.begin();
    try {
      return await task();
    } finally {
      finish();
    }
  }
}
