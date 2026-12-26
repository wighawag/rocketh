// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Once, failFree} from "./Fail.sol";
import {Guarded} from "./Guarded.sol";

error Shared();

interface IOther {
    function ping() external returns (uint256);
    function poke() external;
}

interface INear {
    function near() external;
    function guardedNear() external;
    function total() external view returns (uint256);
}

abstract contract Parent {
    function overridden() external virtual {}
}

contract Inner {
    function fail() external pure {
        revert Shared();
    }

    function failWithMessage() external pure {
        require(false, "same");
    }

    function overflow(uint256 v) external pure returns (uint256) {
        return v - 1;
    }

    uint256[] internal pushed;

    function write() external {
        pushed.push(9);
    }

    function writes() external {
        for (uint256 i = 0; i < 5; i++) {
            pushed.push(i);
        }
    }

    function costly() external {
        for (uint256 i = 0; i < 30; i++) {
            pushed.push(i);
        }
        require(false, "later");
    }

    fallback() external {}
}

/// Failures that are easily blamed on the wrong place.
contract Tricky is Guarded, INear, Parent {
    uint256 public n;
    Inner internal inner = new Inner();

    // one error in several places, which an optimizer merges

    function first(uint256 v) external {
        if (v == 9) revert Shared();
        n = v + 4;
    }

    function second(uint256 v) external {
        n += v * 3;
        if (v == 9) revert Shared();
    }

    function merged(uint256 v) external {
        if (v != 1) { n++; } else { revert Shared(); }
        if (v != 2) { n += 5; } else { revert Shared(); }
        n = 4;
    }

    function helper(uint256 v) external {
        if (v == 1) failFree();
        n = v + 4;
        if (v != 5) { n++; } else { revert Once(); }
    }

    function messages(uint256 v) external {
        require(v != 1, "bad");
        n++;
        require(v != 2, "bad");
    }

    // a failure that was ignored, then one with the same data

    function ignored() external {
        try inner.fail() {} catch {}
        revert Shared();
    }

    function ignoredMessage() external {
        (bool ok,) = address(inner).call(abi.encodeCall(Inner.failWithMessage, ()));
        require(ok, "same");
    }

    function ignoredPanic(uint256 v) external returns (uint256) {
        try inner.overflow(0) {} catch {}
        return v - 1;
    }

    function ignoredThenAssembly() external {
        try inner.fail() {} catch {}
        bytes4 selector = Shared.selector;
        assembly {
            mstore(0, selector)
            revert(0, 4)
        }
    }

    function ignoredThenEncoded(uint256[] memory a) external {
        try inner.fail() {} catch {}
        bytes4 selector = Shared.selector;
        assembly {
            mstore(0, selector)
            mstore(4, mload(a))
            revert(0, 4)
        }
    }

    function passedOnByHand() external {
        (bool ok, bytes memory data) = address(inner).call(abi.encodeCall(Inner.fail, ()));
        if (!ok) {
            assembly {
                revert(add(data, 0x20), mload(data))
            }
        }
    }

    // no data, and not for the first reason that comes to mind

    function slice(address nobody, bytes calldata d) external returns (bytes calldata) {
        (bool ok,) = nobody.call(abi.encodeCall(IOther.poke, ()));
        require(ok, "x");
        return d[4:];
    }

    function decode(address nobody, bytes calldata d) external returns (uint256) {
        (bool ok,) = nobody.call(abi.encodeCall(IOther.poke, ()));
        require(ok, "x");
        return abi.decode(d, (uint256));
    }

    function requiredName() external returns (uint256) {
        IOther required = IOther(address(inner));
        return required.ping();
    }

    // declared more than once

    uint256 public total;

    function near() external {
        n++;
    }

    function overridden() external override {
        n++;
    }

    function guardedNear() external onlyOwner {
        n++;
    }

    // what it calls runs out of gas, and it has some left

    function callsCostly() external {
        inner.costly();
    }

    // slots an access list can name

    uint256[8] internal info;

    function readsInfo() internal view returns (uint256 sum) {
        for (uint256 i = 0; i < 8; i++) {
            sum += info[i];
        }
    }

    function readsThenFails() external {
        require(readsInfo() == 1, "after reading");
        n++;
    }

    function callsThenReads() external {
        (bool ok, bytes memory data) = address(inner).call(abi.encodeCall(Inner.costly, ()));
        if (!ok && readsInfo() == 0) {
            assembly {
                revert(add(data, 0x20), mload(data))
            }
        }
    }

    function readsThenCalls() external {
        require(readsInfo() == 0, "read");
        (bool ok,) = address(inner).call(abi.encodeCall(Inner.writes, ()));
        require(ok, "call failed");
        require(n == 1, "not allowed");
    }

    /// The second check is in assembly because little gas is left for it when what it called ran out.
    function callsTwo() external {
        require(readsInfo() == 0, "read");
        (bool ok,) = address(inner).call(abi.encodeCall(Inner.writes, ()));
        if (!ok) return;
        address to = address(inner);
        bytes4 write = Inner.write.selector;
        bytes4 shared = Shared.selector;
        assembly {
            mstore(0, write)
            if iszero(call(gas(), to, 0, 0, 4, 0, 0)) {
                mstore(0, shared)
                revert(0, 4)
            }
        }
        revert("both done");
    }

    // the rest

    function guarded() external onlyOwner {
        n++;
    }

    function notAscii(uint256 v) external pure {
        /* éé日本 */ require(v != 1, "no");
    }
}
