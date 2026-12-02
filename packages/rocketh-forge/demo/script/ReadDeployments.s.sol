// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Deployer, getDeployer} from "../generated/solidity/Deployments.g.sol";

interface ScriptVm {
    function startBroadcast() external;
    function stopBroadcast() external;
}

/// @notice A forge script operating on what rocketh deployed, found by name.
contract ReadDeployments {
    function run() external {
        ScriptVm vm = ScriptVm(address(uint160(uint256(keccak256("hevm cheat code")))));
        vm.startBroadcast();
        // called under broadcast on purpose: it makes no transaction, so the script sends only `inc`
        Deployer deployer = getDeployer();
        deployer.Counter().inc();
        vm.stopBroadcast();
    }
}
