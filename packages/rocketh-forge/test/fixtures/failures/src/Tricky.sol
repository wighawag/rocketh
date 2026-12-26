// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Guarded} from "./Guarded.sol";

error Shared();

interface IOther {
    function ping() external returns (uint256);
    function poke() external;
}

contract Inner {
    function fail() external pure {
        revert Shared();
    }

    function failWithMessage() external pure {
        require(false, "same");
    }

    fallback() external {}
}

/// Failures that are easily blamed on the wrong place.
contract Tricky is Guarded {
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

    // the rest

    function guarded() external onlyOwner {
        n++;
    }

    function notAscii(uint256 v) external pure {
        /* éé日本 */ require(v != 1, "no");
    }
}
