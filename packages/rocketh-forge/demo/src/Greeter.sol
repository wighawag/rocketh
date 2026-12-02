// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice The implementation of "Greeter", deployed behind a proxy.
contract Greeter {
    string internal _greeting;
    bool internal _initialised;

    function init(string calldata greeting_) external {
        require(!_initialised, "ALREADY_INITIALISED");
        _initialised = true;
        _greeting = greeting_;
    }

    function greeting() external view returns (string memory) {
        return _greeting;
    }

    function setGreeting(string calldata greeting_) external {
        _greeting = greeting_;
    }
}
