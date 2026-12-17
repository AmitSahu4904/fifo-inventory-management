export default function SimulateButton({ isSimulating, onSimulate }) {
  return (
    <button
      type="button"
      className="btn btn-primary"
      onClick={onSimulate}
      disabled={isSimulating}
    >
      {isSimulating ? 'Publishing Kafka Events...' : 'Simulate Transactions (7 Events)'}
    </button>
  );
}
