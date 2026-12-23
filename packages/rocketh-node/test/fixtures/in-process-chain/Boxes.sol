// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// Compiled into `boxes.ts` with solc 0.8.28 (evmVersion cancun, optimizer on, no metadata hash).

contract BoxV1 {
    uint256 public value;
    address public setter;

    function set(uint256 newValue) external {
        value = newValue;
        setter = msg.sender;
    }

    function version() external pure virtual returns (uint256) {
        return 1;
    }
}

contract BoxV2 is BoxV1 {
    function version() external pure override returns (uint256) {
        return 2;
    }
}

abstract contract Upgradeable {
    address public immutable owner;

    constructor(address owner_) {
        owner = owner_;
    }

    function upgradeTo(address implementation) external {
        require(msg.sender == owner);
        assembly {
            sstore(0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc, implementation)
        }
    }
}

contract UUPSBoxV1 is BoxV1, Upgradeable {
    constructor(address owner_) Upgradeable(owner_) {}
}

contract UUPSBoxV2 is BoxV2, Upgradeable {
    constructor(address owner_) Upgradeable(owner_) {}
}
