/**
 * A transaction the node refused because running it reverts, most often while estimating its gas.
 *
 * Unlike `UnsuccessfulTransactionError` there is no receipt. It does not claim that nothing
 * was mined: Hardhat's in-process network can mine a transaction that reverts and answer the send
 * with an error all the same.
 *
 * `cause` is what the node or the wallet threw, and `data` the revert data found in it.
 */
export class TransactionRevertedError extends Error {
	constructor(
		/** What reverted, for the message: `setMessage on GreetingsRegistry`. */
		readonly subject: string,
		/** The decoded reason: `InvalidMessage("")`, `Error("msg")`, `Panic(0x11): ...`. */
		readonly revertReason: string,
		readonly data: `0x${string}`,
		cause: unknown,
	) {
		super(`${subject} reverted with ${revertReason}`, {cause});
		this.name = 'TransactionRevertedError';
	}
}
