// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// ADR-018: separate zero-opening-supply issuer demo; fiat backing is simulated.
/// Contract roles do not attest deposits or business approvals; issuer services do.
contract BesuIssuerUSD is ERC20, AccessControl, Pausable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    // Provisioned explicitly in the later redemption batch; never granted on deployment.
    bytes32 public constant BURNER_ROLE = keccak256("BURNER_ROLE");
    bytes32 public constant POLICY_ROLE = keccak256("POLICY_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    mapping(address => bool) public allowed;
    mapping(address => bool) public blocked;
    mapping(address => bool) public frozen;
    mapping(bytes32 => bytes32) public mintOperations;
    struct Redemption {address owner;uint256 amount;bytes32 fingerprint;uint8 state;}
    mapping(bytes32 => Redemption) public redemptions;
    bool private escrowMovement;
    event RedemptionLocked(bytes32 indexed operationId,bytes32 indexed fingerprint,address indexed owner,uint256 amount);
    event RedemptionBurned(bytes32 indexed operationId,bytes32 indexed fingerprint,address indexed owner,uint256 amount);
    event RedemptionReleased(bytes32 indexed operationId,bytes32 indexed fingerprint,address indexed owner,uint256 amount);
    uint256 public immutable maximumSupply;
    uint256 public immutable maximumMint;
    event WalletPolicy(address indexed wallet, bool allowed, bool blocked, bool frozen);
    event Issuance(bytes32 indexed operationId, bytes32 indexed fingerprint, address indexed recipient, uint256 amount);

    constructor(address admin, address minter, address policy, address pauser,
                uint256 supplyLimit, uint256 mintLimit) ERC20("Besu Issuer Demo USD", "IDEMOUSD") {
        require(admin != address(0) && minter != address(0) && policy != address(0) && pauser != address(0), "ROLE_ADDRESS_REQUIRED");
        require(admin != minter && minter != policy && minter != pauser, "MINT_AUTHORITY_SEPARATION_REQUIRED");
        require(mintLimit > 0 && supplyLimit >= mintLimit, "LIMIT_REQUIRED");
        maximumSupply = supplyLimit;
        maximumMint = mintLimit;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
        _grantRole(POLICY_ROLE, policy);
        _grantRole(PAUSER_ROLE, pauser);
    }
    function decimals() public pure override returns (uint8) { return 6; }

    function setWalletPolicy(address wallet, bool eligible, bool deny, bool freeze) external onlyRole(POLICY_ROLE) {
        require(wallet != address(0) && wallet != address(this), "CUSTOMER_WALLET_REQUIRED");
        allowed[wallet] = eligible;
        blocked[wallet] = deny;
        frozen[wallet] = freeze;
        emit WalletPolicy(wallet, eligible, deny, freeze);
    }
    function pause() external onlyRole(PAUSER_ROLE) { _pause(); }
    function unpause() external onlyRole(PAUSER_ROLE) { _unpause(); }

    function mint(bytes32 operationId, bytes32 fingerprint, address recipient, uint256 amount)
        external onlyRole(MINTER_ROLE) whenNotPaused {
        require(operationId != bytes32(0) && fingerprint != bytes32(0), "OPERATION_REQUIRED");
        require(mintOperations[operationId] == bytes32(0), "OPERATION_ALREADY_EXECUTED");
        require(amount > 0 && amount <= maximumMint && amount % 10000 == 0, "MINT_AMOUNT_INVALID");
        require(totalSupply() + amount <= maximumSupply, "SUPPLY_LIMIT");
        mintOperations[operationId] = keccak256(abi.encode(fingerprint, recipient, amount));
        _mint(recipient, amount);
        emit Issuance(operationId, fingerprint, recipient, amount);
    }
    // Operation-bound custody primitives preserve the immutable token's later redemption path.
    // Business approval, simulated payout and redemption APIs are a separate delivery batch.
    function lockRedemption(bytes32 operationId,bytes32 fingerprint,uint256 amount) external whenNotPaused {
        require(operationId != bytes32(0) && fingerprint != bytes32(0), "OPERATION_REQUIRED");
        require(redemptions[operationId].state == 0, "OPERATION_ALREADY_EXECUTED");
        require(amount > 0 && amount <= maximumMint && amount % 10000 == 0, "REDEMPTION_AMOUNT_INVALID");
        redemptions[operationId] = Redemption(msg.sender,amount,fingerprint,1);
        escrowMovement = true;
        _transfer(msg.sender,address(this),amount);
        escrowMovement = false;
        emit RedemptionLocked(operationId,fingerprint,msg.sender,amount);
    }
    function burnRedemption(bytes32 operationId,bytes32 fingerprint) external onlyRole(BURNER_ROLE) whenNotPaused {
        Redemption storage r = redemptions[operationId];
        require(r.state == 1 && r.fingerprint == fingerprint, "LOCKED_REDEMPTION_REQUIRED");
        r.state = 2;
        _requireWallet(r.owner);
        escrowMovement = true;
        _burn(address(this),r.amount);
        escrowMovement = false;
        emit RedemptionBurned(operationId,fingerprint,r.owner,r.amount);
    }
    function releaseRedemption(bytes32 operationId,bytes32 fingerprint) external onlyRole(BURNER_ROLE) whenNotPaused {
        Redemption storage r = redemptions[operationId];
        require(r.state == 1 && r.fingerprint == fingerprint, "LOCKED_REDEMPTION_REQUIRED");
        r.state = 3;
        escrowMovement = true;
        _transfer(address(this),r.owner,r.amount);
        escrowMovement = false;
        emit RedemptionReleased(operationId,fingerprint,r.owner,r.amount);
    }
    function _update(address from, address to, uint256 amount) internal override whenNotPaused {
        if (from == address(this) || to == address(this)) require(escrowMovement, "OPERATION_BOUND_CUSTODY_REQUIRED");
        if (from != address(0) && from != address(this)) _requireWallet(from);
        if (to != address(0) && to != address(this)) _requireWallet(to);
        super._update(from, to, amount);
    }
    function _requireWallet(address wallet) private view {
        require(wallet != address(this) && allowed[wallet] && !blocked[wallet] && !frozen[wallet], "WALLET_RESTRICTED");
    }
}
