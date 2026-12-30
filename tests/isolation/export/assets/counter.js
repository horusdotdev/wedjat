let count = 0;
document.getElementById("next").addEventListener("click", () => {
  document.getElementById("count").textContent = "Step " + ++count;
});
