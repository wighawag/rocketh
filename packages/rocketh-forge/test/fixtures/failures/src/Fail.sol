// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

error Once();

function failFree() pure {
    revert Once();
}
