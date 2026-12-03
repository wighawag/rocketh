// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

contract Token {
    mapping(address => uint256) public balanceOf;

    constructor(uint256 supply) {
        balanceOf[msg.sender] = supply;
    }
}
