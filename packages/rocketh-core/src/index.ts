// Re-export types
export type * from './types.js';

// Re-export errors
export {UnknownSignerError, type UnknownSignerErrorData, type UnknownSignerContractCall} from './errors.js';

// Re-export JSON utilities
export {
	postfixBigIntReplacer,
	bigIntToStringReplacer,
	postfixBigIntReviver,
	JSONToString,
	stringToJSON,
	toJSONCompatibleLinkedData,
} from './json.js';

// Re-export artifact utilities
export {mergeABIs, mergeArtifacts} from './artifacts.js';

// Re-export revert-data decoding (used to explain a mined transaction that reverted)
export {decodeRevertData, extractRevertData, revertDataToName} from './revert.js';

// Re-export what puts Solidity lines on an error (what finds them is in ./solidity-trace, which this does not import)
export {
	addSolidityTrace,
	addToMessage,
	failureTraceOf,
	hideFailureTrace,
	nameAddresses,
	ranAsMined,
	solidityTraceOf,
	takeSolidityTrace,
	type FailedFrame,
	type FailureTrace,
	type WithSolidityTrace,
} from './solidity-error.js';

// Re-export naming of calls, events and errors (rocketh's own output, and the log of a local node)
export {
	createContractDecoder,
	decoderOfDeployments,
	revertReasonFrom,
	baseRecordName,
	type ContractDecoder,
	type KnownContract,
} from './decoder.js';

// Re-export transaction fee resolution (shared by @rocketh/deploy and @rocketh/read-execute)
export {resolveTransactionFees, type TransactionFeeOptions, type TransactionFees} from './fees.js';

// Re-export environment utilities
export {withEnvironment, enhanceEnvIfNeeded} from './environment.js';

// Re-export providers
export {TransactionHashTrackerProvider, type TransactionHashTracker} from './providers/index.js';
