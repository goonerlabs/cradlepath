/** The person sent something wrong and can correct it. The message is safe to show. Any other error is our fault. */
export class InvalidInput extends RangeError {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInput";
  }
}
